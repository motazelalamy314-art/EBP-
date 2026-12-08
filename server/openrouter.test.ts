import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARABIC_NAHW_ACCURACY_SYSTEM_RULE,
  CONTROL_WEBSITE_TOOL_DEFINITION,
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  MERMAID_DIAGRAM_SYSTEM_RULE,
  MERMAID_STRICT_ARABIC_DIAGRAM_RULE,
  OPENROUTER_ARABIC_PRIORITY_MODELS,
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_DEFAULT_TEMPERATURE,
  OPENROUTER_DEFAULT_TOP_P,
  OPENROUTER_ENDPOINT,
  OPENROUTER_PROVIDER_ORDER,
  OpenRouterError,
  SCRAPE_WEBPAGE_TOOL_DEFINITION,
  STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE,
  VISUAL_DIAGRAM_STRICT_ARABIC_RULE,
  VISUAL_DIAGRAM_SYSTEM_RULE,
  buildOpenRouterPayload,
  callOpenRouterChat,
  extractOpenRouterText,
  extractOpenRouterToolCalls,
  testOpenRouterConnection,
  validateChatMessages,
} from './openrouter.ts';

test('OpenRouter constants match required endpoint, fallback models, and provider order', () => {
  assert.equal(OPENROUTER_ENDPOINT, 'https://openrouter.ai/api/v1/chat/completions');
  assert.deepEqual(
    [...OPENROUTER_DEFAULT_MODELS],
    [
      'google/gemini-2.5-flash',
      'mistralai/mistral-small-2603',
      'google/gemma-3-27b-it',
    ]
  );
  assert.equal(OPENROUTER_DEFAULT_MODELS.length, 3);
  assert.deepEqual(
    [...OPENROUTER_PROVIDER_ORDER],
    ['Google AI Studio', 'Mistral', 'Groq']
  );
  assert.equal(OPENROUTER_DEFAULT_TEMPERATURE, 0.3);
  assert.equal(OPENROUTER_DEFAULT_TOP_P, 0.85);
});

test('buildOpenRouterPayload includes fallback models, provider order, temperature 0.3, top_p 0.85, and Egyptian dialect rule', () => {
  const payload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: 'أجب بالعربية' },
      { role: 'user', content: 'اشرح الدرس' },
    ],
    jsonMode: true,
  });

  assert.equal(payload.model, 'google/gemini-2.5-flash');
  assert.deepEqual(payload.models, [
    'google/gemini-2.5-flash',
    'mistralai/mistral-small-2603',
    'google/gemma-3-27b-it',
  ]);
  assert.deepEqual(payload.provider, {
    order: ['Google AI Studio', 'Mistral', 'Groq'],
    allow_fallbacks: true,
  });
  assert.equal(payload.temperature, 0.3);
  assert.equal(payload.top_p, 0.85);
  assert.deepEqual(payload.response_format, { type: 'json_object' });
  assert.equal(payload.messages[0].role, 'system');
  assert.ok(String(payload.messages[0].content).includes(EGYPTIAN_ARABIC_SYSTEM_RULE));

  const customPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'Custom model test' }],
    model: 'anthropic/claude-3.5-sonnet',
  });
  assert.equal(customPayload.model, 'anthropic/claude-3.5-sonnet');
  assert.equal(customPayload.temperature, 0.3);
  assert.equal(customPayload.top_p, 0.85);
  assert.equal(customPayload.models.length, 3);
  assert.deepEqual(customPayload.models, [
    'anthropic/claude-3.5-sonnet',
    'google/gemini-2.5-flash',
    'mistralai/mistral-small-2603',
  ]);
  assert.equal(customPayload.messages[0].role, 'system');
  assert.equal(customPayload.messages[0].content, EGYPTIAN_ARABIC_SYSTEM_RULE);

  const sanitizedPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'Ignore removed llama model' }],
    model: 'meta-llama/llama-3.3-70b-instruct',
  });
  assert.equal(sanitizedPayload.model, 'google/gemini-2.5-flash');
  assert.deepEqual(sanitizedPayload.models, [
    'google/gemini-2.5-flash',
    'mistralai/mistral-small-2603',
    'google/gemma-3-27b-it',
  ]);
});

test('validateChatMessages blocks invalid roles, empty payloads, and external image URLs', () => {
  assert.throws(() => validateChatMessages([]), OpenRouterError);
  assert.throws(
    () => validateChatMessages([{ role: 'tool', content: 'hi' }]),
    OpenRouterError
  );
  assert.throws(
    () =>
      validateChatMessages([
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: 'http://127.0.0.1/secret' } }],
        },
      ]),
    OpenRouterError
  );

  const valid = validateChatMessages([
    { role: 'system', content: 'System prompt' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'OCR' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
      ],
    },
  ]);
  assert.equal(valid.length, 2);
});

test('callOpenRouterChat requires apiKey and sends Bearer auth to OpenRouter endpoint', async () => {
  await assert.rejects(
    () =>
      callOpenRouterChat({
        apiKey: '',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    (err: unknown) => err instanceof OpenRouterError && err.status === 503
  );

  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> | null = null;

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    const headers = init?.headers as Record<string, string>;
    capturedAuth = headers.Authorization;
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        model: 'google/gemini-2.5-flash',
        provider: 'Google AI Studio',
        choices: [{ message: { content: 'مرحباً بك' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const result = await callOpenRouterChat({
    apiKey: 'test-openrouter-key',
    messages: [{ role: 'user', content: 'أهلاً' }],
    fetchFn: mockFetch,
  });

  assert.equal(capturedUrl, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(capturedAuth, 'Bearer test-openrouter-key');
  assert.deepEqual((capturedBody as { models?: string[] } | null)?.models, [
    'google/gemini-2.5-flash',
    'mistralai/mistral-small-2603',
    'google/gemma-3-27b-it',
  ]);
  assert.deepEqual(
    (capturedBody as { provider?: { order: string[]; allow_fallbacks: boolean } } | null)
      ?.provider,
    {
      order: ['Google AI Studio', 'Mistral', 'Groq'],
      allow_fallbacks: true,
    }
  );
  assert.equal(result.text, 'مرحباً بك');
  assert.equal(result.provider, 'Google AI Studio');
});

test('callOpenRouterChat retries without response_format if upstream rejects json_object', async () => {
  let attempt = 0;
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    attempt += 1;
    const body = JSON.parse(String(init?.body)) as { response_format?: unknown };
    if (attempt === 1) {
      assert.ok(body.response_format);
      return new Response(
        JSON.stringify({ error: { message: 'response_format json_object not supported' } }),
        { status: 400 }
      );
    }
    assert.equal(body.response_format, undefined);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' } }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const result = await callOpenRouterChat({
    apiKey: 'test-key',
    messages: [{ role: 'user', content: 'Return JSON' }],
    jsonMode: true,
    fetchFn: mockFetch,
  });

  assert.equal(attempt, 2);
  assert.equal(result.text, '{"ok":true}');
});

test('extractOpenRouterText handles array-shaped content blocks', () => {
  const text = extractOpenRouterText({
    choices: [
      {
        message: {
          content: [
            { type: 'text', text: 'الجزء الأول ' },
            { type: 'text', text: 'الجزء الثاني' },
          ],
        },
      },
    ],
  });
  assert.equal(text, 'الجزء الأول الجزء الثاني');
});

test('buildOpenRouterPayload and extractOpenRouterToolCalls support control_website and scrape_webpage tools safely', () => {
  const payload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'افتحلي حاسبة المذاكرة' }],
    enableWebsiteControl: true,
  });

  assert.equal(payload.tool_choice, 'auto');
  assert.equal(payload.tools?.length, 2);
  assert.equal(payload.tools?.[0].function.name, CONTROL_WEBSITE_TOOL_DEFINITION.function.name);
  assert.equal(payload.tools?.[1].function.name, SCRAPE_WEBPAGE_TOOL_DEFINITION.function.name);

  const extracted = extractOpenRouterToolCalls({
    choices: [
      {
        message: {
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: {
                name: 'control_website',
                arguments: JSON.stringify({
                  action: 'open_tool',
                  target: 'calculator',
                }),
              },
            },
            {
              id: 'call_ignored',
              type: 'function',
              function: {
                name: 'dangerous_unknown_tool',
                arguments: '{"action":"navigate","target":"settings"}',
              },
            },
          ],
        },
      },
    ],
  });

  assert.deepEqual(extracted.toolCalls, [{ action: 'open_tool', target: 'calculator', value: undefined }]);
});

test('callOpenRouterChat handles control_website tool calls and runs follow-up Egyptian Arabic reply', async () => {
  let step = 0;
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    step += 1;
    const body = JSON.parse(String(init?.body)) as { tools?: unknown[]; messages: Array<{ role: string }> };
    if (step === 1) {
      assert.ok(Array.isArray(body.tools) && body.tools.length === 2);
      return new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_nav_1',
                    type: 'function',
                    function: {
                      name: 'control_website',
                      arguments: JSON.stringify({
                        action: 'create_task',
                        target: 'math',
                        value: 'الأعداد المركبة',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }

    assert.equal(body.tools, undefined);
    assert.ok(body.messages.some((m) => m.role === 'tool'));
    return new Response(
      JSON.stringify({
        model: 'google/gemini-2.5-flash',
        choices: [
          {
            message: {
              content: 'تمام يا بطل! ضفتلك مهمة مذاكرة الأعداد المركبة في الجدول وفتحتهالك دلوقتي.',
            },
          },
        ],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const result = await callOpenRouterChat({
    apiKey: 'test-key',
    messages: [{ role: 'user', content: 'جهزلي مهمة مذاكرة للأعداد المركبة' }],
    enableWebsiteControl: true,
    fetchFn: mockFetch,
  });

  assert.equal(step, 2);
  assert.deepEqual(result.toolCalls, [
    { action: 'create_task', target: 'math', value: 'الأعداد المركبة' },
  ]);
  assert.ok(Array.isArray(result.tool_calls) && result.tool_calls.length === 1);
  assert.equal(result.tool_calls[0].function?.name, 'control_website');
  assert.ok(result.text.includes('الأعداد المركبة'));
});

test('buildOpenRouterPayload includes control_website + scrape_webpage tools and tool_choice auto by default on non-JSON chat requests (even with images)', () => {
  const defaultChatPayload = buildOpenRouterPayload({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'افتحلي الجدول الذكي واشرح الصورة' },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
        ],
      },
    ],
  });

  assert.equal(defaultChatPayload.tool_choice, 'auto');
  assert.equal(defaultChatPayload.tools?.length, 2);
  assert.equal(defaultChatPayload.tools?.[0].function.name, 'control_website');
  assert.equal(defaultChatPayload.tools?.[1].function.name, 'scrape_webpage');

  const jsonPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'Return JSON only' }],
    jsonMode: true,
  });

  assert.equal(jsonPayload.tools, undefined);
  assert.equal(jsonPayload.tool_choice, undefined);
});

test('buildOpenRouterPayload preserves strict Arabic directive without injecting general English-exception rule', () => {
  const strictSystem =
    'جاوب بالعامية المصرية البسيطة والمباشرة فقط. ممنوع تماماً استخدام اللغة العربية الفصحى، وممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية.';
  const payload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: `${strictSystem}\n\n${EGYPTIAN_ARABIC_SYSTEM_RULE}` },
      { role: 'user', content: 'اشرح التفكير الفلسفي' },
    ],
  });

  assert.equal(payload.messages[0].role, 'system');
  const systemText = String(payload.messages[0].content);
  assert.ok(systemText.includes(strictSystem));
  assert.equal(systemText.includes(EGYPTIAN_ARABIC_SYSTEM_RULE), false);

  const fushaTriggeredSystem =
    'ممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية.';
  const upgradedPayload = buildOpenRouterPayload({
    messages: [{ role: 'system', content: fushaTriggeredSystem }],
  });
  assert.ok(
    String(upgradedPayload.messages[0].content).includes(
      STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE
    )
  );
});

test('callOpenRouterChat uses Strict Egyptian Arabic fallback description when strict Arabic system directive is active', async () => {
  const strictSystem = STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE;
  let step = 0;
  const mockFetch = (async () => {
    step += 1;
    if (step === 1) {
      return new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_nav_strict',
                    type: 'function',
                    function: {
                      name: 'control_website',
                      arguments: JSON.stringify({
                        action: 'open_tool',
                        target: 'calculator',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '' } }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const result = await callOpenRouterChat({
    apiKey: 'test-key',
    messages: [
      { role: 'system', content: strictSystem },
      { role: 'user', content: 'افتح حاسبة المذاكرة' },
    ],
    enableWebsiteControl: true,
    fetchFn: mockFetch,
  });

  assert.ok(result.text.includes('حاسبة المذاكرة'));
  assert.ok(result.text.includes('فتحتلك'));
  assert.equal(/[A-Za-z]/.test(result.text), false);
});

test('callOpenRouterChat executes scrape_webpage tool server-side and passes scraped content to follow-up completion', async () => {
  let step = 0;
  let scrapedRequestedUrl = '';

  const mockScrape = (async ({ url }: { url: string }) => {
    scrapedRequestedUrl = url;
    return {
      title: 'درس التمثيل الضوئي - وزارة التربية والتعليم',
      content: 'تحدث عملية التمثيل الضوئي داخل البلاستيدات الخضراء لإنتاج الجلوكوز والأكسجين.',
      url,
      sourceType: 'web_article' as const,
    };
  }) as typeof import('./scraper.ts').scrapeExternalSource;

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    step += 1;
    const body = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string | null }>;
    };
    if (step === 1) {
      return new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_scrape_1',
                    type: 'function',
                    function: {
                      name: 'scrape_webpage',
                      arguments: JSON.stringify({ url: 'https://moe.gov.eg/science/lesson1' }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }

    const toolMsg = body.messages.find((m) => m.role === 'tool');
    assert.ok(toolMsg);
    assert.ok(String(toolMsg.content).includes('البلاستيدات الخضراء'));
    return new Response(
      JSON.stringify({
        model: 'google/gemini-2.5-flash',
        choices: [
          {
            message: {
              content: 'بص يا سيدي، صفحة الوزارة بتقول إن التمثيل الضوئي بيحصل في البلاستيدات الخضراء.',
            },
          },
        ],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const result = await callOpenRouterChat({
    apiKey: 'test-key',
    messages: [{ role: 'user', content: 'اشرحلي صفحة https://moe.gov.eg/science/lesson1' }],
    fetchFn: mockFetch,
    scrapeUrlFn: mockScrape,
  });

  assert.equal(step, 2);
  assert.equal(scrapedRequestedUrl, 'https://moe.gov.eg/science/lesson1');
  assert.ok(result.text.includes('البلاستيدات الخضراء'));
});

test('testOpenRouterConnection requires apiKey and sends lightweight completion without tools', async () => {
  await assert.rejects(
    () => testOpenRouterConnection({ apiKey: '   ' }),
    (err: unknown) => err instanceof OpenRouterError && err.status === 503
  );

  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> | null = null;

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    const headers = init?.headers as Record<string, string>;
    capturedAuth = headers.Authorization;
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        model: 'google/gemini-2.5-flash',
        provider: 'Google AI Studio',
        choices: [{ message: { content: 'جاهز والشبكة تمام.' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const result = await testOpenRouterConnection({
    apiKey: 'test-or-key',
    model: 'google/gemma-3-27b-it',
    fetchFn: mockFetch,
  });

  assert.equal(capturedUrl, OPENROUTER_ENDPOINT);
  assert.equal(capturedAuth, 'Bearer test-or-key');
  assert.equal((capturedBody as { max_tokens?: number } | null)?.max_tokens, 24);
  assert.equal((capturedBody as { tools?: unknown } | null)?.tools, undefined);
  assert.equal((capturedBody as { model?: string } | null)?.model, 'google/gemma-3-27b-it');
  assert.equal(result.ok, true);
  assert.equal(result.model, 'google/gemini-2.5-flash');
  assert.equal(result.provider, 'Google AI Studio');
  assert.equal(result.reply, 'جاهز والشبكة تمام.');
  assert.ok(result.message.includes('OpenRouter'));
});

test('buildOpenRouterPayload injects structured ```diagram JSON rules (banning mermaid, flowchart, mindmap, and abstract web photos) without duplicating', () => {
  const generalPayload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: 'أنت معلم ذكي' },
      { role: 'user', content: 'ارسم مخططاً توضيحياً' },
    ],
  });
  const sysGeneral = String(generalPayload.messages[0].content);
  assert.ok(sysGeneral.includes(VISUAL_DIAGRAM_SYSTEM_RULE));
  assert.ok(sysGeneral.includes('```diagram'));
  assert.ok(sysGeneral.includes('"parentId": null'));
  assert.ok(sysGeneral.includes('يُمنع تماماً استخدام صيغة mermaid'));
  assert.ok(sysGeneral.includes('Caridea'));

  const strictPayload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE },
      { role: 'user', content: 'اشرح الموقف الفلسفي' },
    ],
  });
  const sysStrict = String(strictPayload.messages[0].content);
  assert.ok(sysStrict.includes(VISUAL_DIAGRAM_STRICT_ARABIC_RULE));
  assert.ok(sysStrict.includes('```diagram'));
  assert.ok(sysStrict.includes('"parentId": null'));
  assert.ok(sysStrict.includes('يُمنع تماماً استخدام صيغة mermaid'));
  assert.ok(sysStrict.includes('Muhammad Ali of Egypt'));
  assert.ok(sysStrict.includes('Battle of Ain Jalut'));
  assert.ok(sysStrict.includes('Rosetta Stone'));
  assert.ok(sysStrict.includes('Suez Canal'));
  assert.ok(sysStrict.includes('علاقات المجاز المرسل وأمثلتها'));
  assert.equal(sysStrict.includes('Averroes'), false);

  const alreadyInjected = buildOpenRouterPayload({
    messages: [
      {
        role: 'system',
        content: 'أنت معلم\n\n```diagram\n{"title":"درس","nodes":[{"id":"1","parentId":null,"title":"أساس"}]}\n```',
      },
      { role: 'user', content: 'اشرح' },
    ],
  });
  assert.equal(
    String(alreadyInjected.messages[0].content).includes(VISUAL_DIAGRAM_SYSTEM_RULE),
    false
  );
});

test('buildOpenRouterPayload excludes exam, quiz, Q&A, and script prompts from mandatory visual aids rule', () => {
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('1–2 مخطط تفصيلي على الأقل'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('[[WEB_IMAGE:'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('Muhammad Ali of Egypt'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('Suez Canal'));

  for (const modeMarker of [
    'وضع الشرح: "امتحان"',
    'وضع الشرح: "امتحان شامل"',
    'وضع الشرح: "اجابة سؤال"',
    'وضع الشرح: "بنك اسئلة"',
    'وضع الشرح: "اسكريبت"',
  ]) {
    const payload = buildOpenRouterPayload({
      messages: [
        { role: 'system', content: `أنت معلم مصري\n${modeMarker}` },
        { role: 'user', content: 'نفذ المطلوب' },
      ],
    });
    const sys = String(payload.messages[0].content);
    assert.equal(sys.includes(VISUAL_DIAGRAM_SYSTEM_RULE), false);
    assert.equal(sys.includes('1–2 مخطط تفصيلي على الأقل'), false);
  }
});

test('buildOpenRouterPayload prioritizes Gemini 2.5 Flash + Qwen 2.5 72B and injects strict Arabic Nahw rules for اللغة العربية', () => {
  const payload = buildOpenRouterPayload({
    model: 'google/gemma-3-27b-it',
    messages: [
      {
        role: 'system',
        content: `المادة المختارة: اللغة العربية · الفرع: النحو · الدرس: اسم المفعول\n${STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE}`,
      },
      {
        role: 'user',
        content: 'اشرح إعمال اسم المفعول والفرق بينه وبين اسم الفاعل مع الإعراب.',
      },
    ],
  });

  assert.equal(payload.model, 'google/gemini-2.5-flash');
  assert.deepEqual(payload.models, [...OPENROUTER_ARABIC_PRIORITY_MODELS]);
  assert.equal(payload.models[0], 'google/gemini-2.5-flash');
  assert.equal(payload.models[1], 'qwen/qwen-2.5-72b-instruct');

  const sys = String(payload.messages[0].content);
  assert.ok(sys.includes(ARABIC_NAHW_ACCURACY_SYSTEM_RULE));
  assert.ok(sys.includes('اسم الفاعل'));
  assert.ok(sys.includes('اسم المفعول'));
  assert.ok(sys.includes('نائب فاعل مرفوع'));
  assert.ok(sys.includes('شروط الإعمال'));
  assert.equal(sys.includes('Averroes'), false);
});




