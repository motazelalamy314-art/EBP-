import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARABIC_NAHW_ACCURACY_SYSTEM_RULE,
  CONTROL_WEBSITE_TOOL_DEFINITION,
  EGYPTIAN_ARABIC_SYSTEM_RULE,
  ENGLISH_CLEAN_CITATION_AND_EQUATION_RULE,
  ENGLISH_VISUAL_DIAGRAM_RULE,
  MERMAID_DIAGRAM_SYSTEM_RULE,
  MERMAID_STRICT_ARABIC_DIAGRAM_RULE,
  OPENROUTER_ARABIC_PRIORITY_MODELS,
  OPENROUTER_DEFAULT_MAX_TOKENS,
  OPENROUTER_DEFAULT_MODELS,
  OPENROUTER_DEFAULT_TEMPERATURE,
  OPENROUTER_DEFAULT_TOP_P,
  OPENROUTER_ENDPOINT,
  OPENROUTER_PROVIDER_ORDER,
  OPENROUTER_SNAP_SOLVE_MODELS,
  OPENROUTER_VERIFIED_FREE_MODELS,
  OpenRouterError,
  SCRAPE_WEBPAGE_TOOL_DEFINITION,
  SNAP_SOLVE_VERIFICATION_SYSTEM_RULE,
  STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE,
  VISUAL_DIAGRAM_STRICT_ARABIC_RULE,
  VISUAL_DIAGRAM_SYSTEM_RULE,
  buildOpenRouterPayload,
  callOpenRouterChat,
  extractOpenRouterText,
  extractOpenRouterToolCalls,
  isLikelyTruncatedOrIncompleteAnswer,
  sanitizeOpenRouterFreeModel,
  testOpenRouterConnection,
  validateChatMessages,
} from './openrouter.ts';

test('OpenRouter constants match required endpoint, verified :free fallback models, max_tokens, and provider order', () => {
  assert.equal(OPENROUTER_ENDPOINT, 'https://openrouter.ai/api/v1/chat/completions');
  assert.deepEqual(
    [...OPENROUTER_VERIFIED_FREE_MODELS],
    [
      'openrouter/free',
      'google/gemma-3-27b-it:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'mistralai/mistral-small-3.1-24b-instruct:free',
      'qwen/qwen3-235b-a22b:free',
    ]
  );
  assert.deepEqual(
    [...OPENROUTER_DEFAULT_MODELS],
    [
      'openrouter/free',
      'google/gemma-3-27b-it:free',
      'meta-llama/llama-3.3-70b-instruct:free',
    ]
  );
  assert.equal(OPENROUTER_DEFAULT_MODELS.length, 3);
  assert.equal(OPENROUTER_DEFAULT_MAX_TOKENS, 4096);
  assert.deepEqual(
    [...OPENROUTER_PROVIDER_ORDER],
    ['Google AI Studio', 'Mistral', 'Groq']
  );
  assert.equal(OPENROUTER_DEFAULT_TEMPERATURE, 0.3);
  assert.equal(OPENROUTER_DEFAULT_TOP_P, 0.85);
});

test('buildOpenRouterPayload enforces verified :free models, max_tokens 4096 cap, provider order, and Egyptian dialect rule', () => {
  const payload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: 'أجب بالعربية' },
      { role: 'user', content: 'اشرح الدرس' },
    ],
    jsonMode: true,
  });

  assert.equal(payload.model, 'openrouter/free');
  assert.deepEqual(payload.models, [
    'openrouter/free',
    'google/gemma-3-27b-it:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ]);
  assert.equal(payload.max_tokens, 4096);
  assert.deepEqual(payload.provider, {
    order: ['Google AI Studio', 'Mistral', 'Groq'],
    allow_fallbacks: true,
  });
  assert.equal(payload.temperature, 0.3);
  assert.equal(payload.top_p, 0.85);
  assert.deepEqual(payload.response_format, { type: 'json_object' });
  assert.equal(payload.messages[0].role, 'system');
  assert.ok(String(payload.messages[0].content).includes(EGYPTIAN_ARABIC_SYSTEM_RULE));

  // Paid model slugs are strictly rejected and fall back to verified :free defaults
  const rejectedPaidPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'Paid model should be blocked' }],
    model: 'anthropic/claude-3.5-sonnet',
    maxTokens: 16000,
  });
  assert.equal(rejectedPaidPayload.model, 'openrouter/free');
  assert.equal(rejectedPaidPayload.max_tokens, 8192);

  // Explicit 8192 maxTokens (used by "حل نموذجي") is preserved without truncation
  const modelAnswerPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'حل نموذجي مفصل' }],
    maxTokens: 8192,
  });
  assert.equal(modelAnswerPayload.max_tokens, 8192);
  assert.deepEqual(rejectedPaidPayload.models, [
    'openrouter/free',
    'google/gemma-3-27b-it:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ]);
  assert.equal(rejectedPaidPayload.messages[0].role, 'system');
  assert.equal(rejectedPaidPayload.messages[0].content, EGYPTIAN_ARABIC_SYSTEM_RULE);

  // Legacy un-suffixed slugs normalize cleanly to their :free equivalents
  assert.equal(sanitizeOpenRouterFreeModel('google/gemini-2.5-flash'), '');
  assert.equal(sanitizeOpenRouterFreeModel('google/gemma-3-27b-it'), 'google/gemma-3-27b-it:free');
  assert.equal(
    sanitizeOpenRouterFreeModel('mistralai/mistral-small-2603'),
    'mistralai/mistral-small-3.1-24b-instruct:free'
  );
  const legacyNormalizedPayload = buildOpenRouterPayload({
    messages: [{ role: 'user', content: 'Legacy slug test' }],
    model: 'meta-llama/llama-3.3-70b-instruct',
  });
  assert.equal(legacyNormalizedPayload.model, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.deepEqual(legacyNormalizedPayload.models, [
    'meta-llama/llama-3.3-70b-instruct:free',
    'openrouter/free',
    'google/gemma-3-27b-it:free',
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
  assert.equal((capturedBody as { max_tokens?: number } | null)?.max_tokens, 4096);
  assert.deepEqual((capturedBody as { models?: string[] } | null)?.models, [
    'openrouter/free',
    'google/gemma-3-27b-it:free',
    'meta-llama/llama-3.3-70b-instruct:free',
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
        model: 'google/gemma-3-27b-it:free',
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
  assert.equal((capturedBody as { model?: string } | null)?.model, 'google/gemma-3-27b-it:free');
  assert.equal(result.ok, true);
  assert.equal(result.model, 'google/gemma-3-27b-it:free');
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
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('Atmospheric Pressure'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('Solar Radiation'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('for loop'));
  assert.ok(VISUAL_DIAGRAM_SYSTEM_RULE.includes('async/await'));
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

test('buildOpenRouterPayload prioritizes free Arabic models and injects strict Arabic Nahw rules for اللغة العربية', () => {
  const payload = buildOpenRouterPayload({
    model: 'google/gemini-2.5-flash',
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

  assert.equal(payload.model, 'qwen/qwen3-235b-a22b:free');
  assert.deepEqual(payload.models, [...OPENROUTER_ARABIC_PRIORITY_MODELS]);
  assert.equal(payload.models[0], 'qwen/qwen3-235b-a22b:free');
  assert.equal(payload.models[1], 'google/gemma-3-27b-it:free');
  assert.equal(payload.models[2], 'openrouter/free');

  const sys = String(payload.messages[0].content);
  assert.ok(sys.includes(ARABIC_NAHW_ACCURACY_SYSTEM_RULE));
  assert.ok(sys.includes('اسم الفاعل'));
  assert.ok(sys.includes('اسم المفعول'));
  assert.ok(sys.includes('نائب فاعل مرفوع'));
  assert.ok(sys.includes('شروط الإعمال'));
  assert.equal(sys.includes('Averroes'), false);
});

test('callOpenRouterChat treats HTTP 402 as retryable across :free models and falls back to Gemini -> Groq -> Cerebras', async () => {
  // 1) HTTP 402 on first :free model retries on next :free model and succeeds
  const attemptedOrModels: string[] = [];
  const retry402Fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { model: string; max_tokens?: number };
    assert.equal(body.max_tokens, 4096);
    attemptedOrModels.push(body.model);
    if (attemptedOrModels.length === 1) {
      return new Response(
        JSON.stringify({ error: { message: 'This request would exceed your available credits' } }),
        { status: 402 }
      );
    }
    return new Response(
      JSON.stringify({
        model: body.model,
        choices: [{ message: { content: 'تم الشرح بنجاح من النموذج المجاني البديل.' } }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const res402Fallback = await callOpenRouterChat({
    apiKey: 'or-key',
    messages: [{ role: 'user', content: 'اشرحلي الضغط الجوي' }],
    fetchFn: retry402Fetch,
  });
  assert.equal(attemptedOrModels.length, 2);
  assert.equal(attemptedOrModels[0], 'openrouter/free');
  assert.equal(attemptedOrModels[1], 'google/gemma-3-27b-it:free');
  assert.ok(res402Fallback.text.includes('تم الشرح بنجاح'));

  // 2) All :free OpenRouter models return 402 -> direct GEMINI_API_KEY fallback succeeds
  const fallbackChainUrls: string[] = [];
  let geminiHeaderKey = '';
  const directGeminiFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    fallbackChainUrls.push(u);
    if (u.includes('openrouter.ai')) {
      return new Response(JSON.stringify({ error: { message: 'Insufficient credits' } }), {
        status: 402,
      });
    }
    const headers = init?.headers as Record<string, string>;
    geminiHeaderKey = headers['x-goog-api-key'] || '';
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'رد مباشر من Gemini' }] } }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const resGemini = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'direct-gem-key',
    messages: [{ role: 'user', content: 'سؤال' }],
    fetchFn: directGeminiFetch,
  });
  assert.ok(
    fallbackChainUrls.some((u) => u.includes('models/gemini-3.5-flash-lite:generateContent'))
  );
  assert.equal(geminiHeaderKey, 'direct-gem-key');
  assert.equal(resGemini.provider, 'Google Gemini (Direct)');
  assert.equal(resGemini.model, 'gemini-3.5-flash-lite');
  assert.equal(resGemini.text, 'رد مباشر من Gemini');

  // 2b) Direct Gemini HTTP 404 on gemini-3.5-flash-lite retries once with gemini-3-flash
  const geminiRetryUrls: string[] = [];
  const gemini404FallbackFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    geminiRetryUrls.push(u);
    if (u.includes('gemini-3.5-flash-lite:generateContent')) {
      return new Response(
        JSON.stringify({ error: { code: 404, message: 'models/gemini-3.5-flash-lite is not found' } }),
        { status: 404 }
      );
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'رد مباشر من gemini-3-flash البديل' }] } }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const resGemini404Fallback = await callOpenRouterChat({
    apiKey: '',
    geminiApiKey: 'direct-gem-key',
    messages: [{ role: 'user', content: 'سؤال' }],
    fetchFn: gemini404FallbackFetch,
  });
  assert.equal(geminiRetryUrls.length, 2);
  assert.ok(geminiRetryUrls[0].includes('models/gemini-3.5-flash-lite:generateContent'));
  assert.ok(geminiRetryUrls[1].includes('models/gemini-3-flash:generateContent'));
  assert.equal(resGemini404Fallback.model, 'gemini-3-flash');
  assert.equal(resGemini404Fallback.text, 'رد مباشر من gemini-3-flash البديل');

  // 3) OpenRouter 402/502/503 + Gemini 404/503 -> skips Mistral when absent, succeeds via Mistral Direct when key is provided
  const noMistralUrls: string[] = [];
  await assert.rejects(
    () =>
      callOpenRouterChat({
        apiKey: 'or-key',
        geminiApiKey: 'gem-key',
        messages: [{ role: 'user', content: 'اختبار بدون ميسترال' }],
        fetchFn: (async (url: string | URL | Request) => {
          const u = String(url);
          noMistralUrls.push(u);
          if (u.includes('openrouter.ai')) {
            return new Response(JSON.stringify({ error: { message: 'Service unavailable' } }), {
              status: 503,
            });
          }
          if (u.includes('gemini-3.5-flash-lite')) {
            return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
          }
          return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 502 });
        }) as typeof fetch,
      }),
    (err: unknown) => err instanceof OpenRouterError && err.status === 502
  );
  assert.equal(noMistralUrls.some((u) => u.includes('api.mistral.ai')), false);

  const mistralChainUrls: string[] = [];
  let mistralAuth = '';
  const mistralBody: { model?: string; max_tokens?: number } = {};
  const mistralFallbackFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    mistralChainUrls.push(u);
    if (u.includes('api.mistral.ai')) {
      const headers = init?.headers as Record<string, string>;
      mistralAuth = headers.Authorization || '';
      const parsedBody = JSON.parse(String(init?.body || '{}')) as {
        model?: string;
        max_tokens?: number;
      };
      mistralBody.model = parsedBody.model;
      mistralBody.max_tokens = parsedBody.max_tokens;
      return new Response(
        JSON.stringify({
          model: 'mistral-small-latest',
          choices: [{ message: { content: 'رد مباشر من Mistral البديل' } }],
        }),
        { status: 200 }
      );
    }
    if (u.includes('openrouter.ai')) {
      return new Response(JSON.stringify({ error: { message: 'Credits exhausted' } }), { status: 402 });
    }
    if (u.includes('gemini-3.5-flash-lite')) {
      return new Response(JSON.stringify({ error: { message: 'Model not found' } }), { status: 404 });
    }
    return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
  }) as typeof fetch;

  const resMistral = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'gem-key',
    mistralApiKey: 'mistral-user-key',
    messages: [{ role: 'user', content: 'اختبار التحويل لميسترال' }],
    fetchFn: mistralFallbackFetch,
  });
  assert.ok(mistralChainUrls.some((u) => u.includes('openrouter.ai')));
  assert.ok(mistralChainUrls.some((u) => u.includes('gemini-3.5-flash-lite:generateContent')));
  assert.ok(mistralChainUrls.some((u) => u.includes('gemini-3-flash:generateContent')));
  assert.ok(mistralChainUrls.some((u) => u.includes('https://api.mistral.ai/v1/chat/completions')));
  assert.equal(mistralAuth, 'Bearer mistral-user-key');
  assert.equal(mistralBody.model, 'mistral-small-latest');
  assert.equal(mistralBody.max_tokens, 4096);
  assert.equal(resMistral.provider, 'Mistral (Direct)');
  assert.equal(resMistral.model, 'mistral-small-latest');
  assert.equal(resMistral.text, 'رد مباشر من Mistral البديل');
});

test('callOpenRouterChat with preferHighReasoning prioritizes Gemini Direct (gemini-3.5-flash-lite), avoids weak openrouter/free, and falls back to Gemini if OpenRouter truncates', async () => {
  assert.deepEqual(
    [...OPENROUTER_SNAP_SOLVE_MODELS],
    [
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemma-3-27b-it:free',
      'qwen/qwen3-235b-a22b:free',
    ]
  );

  // 1) When geminiApiKey is set and default model ('openrouter/free') is passed, preferHighReasoning calls Gemini Direct first
  const calls1: string[] = [];
  const resDirectFirst = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'gem-key',
    model: 'openrouter/free',
    preferHighReasoning: true,
    expectedQuestionCount: 2,
    maxTokens: 4096,
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: '### وضع الحل المختار: حل بالخطوات' },
      { role: 'user', content: 'حل السؤال 1 والسؤال 2' },
    ],
    fetchFn: (async (url: string | URL | Request) => {
      const u = String(url);
      calls1.push(u);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: '### السؤال 1\nالخطوة 1: الحل هو 4.\n\n### السؤال 2\nالخطوة 1: الحل هو 9.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.equal(calls1.length, 1);
  assert.ok(calls1[0].includes('models/gemini-3.5-flash-lite:generateContent'));
  assert.equal(resDirectFirst.model, 'gemini-3.5-flash-lite');
  assert.equal(resDirectFirst.truncated, false);

  // 2) When OpenRouter runs first (explicit strong model) and returns a truncated / missing-question response,
  // it skips weak openrouter/free and automatically falls back to Gemini Direct (gemini-3.5-flash-lite)
  const attemptedOrModels: string[] = [];
  let hitGeminiFallback = false;
  const resFallbackAfterTruncation = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'gem-key',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    preferHighReasoning: true,
    expectedQuestionCount: 2,
    maxTokens: 4096,
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: '### وضع الحل المختار: حل بالخطوات' },
      { role: 'user', content: 'حل السؤال 1 والسؤال 2' },
    ],
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('openrouter.ai')) {
        const body = JSON.parse(String(init?.body || '{}')) as { model: string; messages: Array<{ content: string }> };
        attemptedOrModels.push(body.model);
        // Verify SnapSolve prompts do NOT get bloated with diagram JSON rules
        assert.equal(String(body.messages[0].content).includes('1–2 مخطط تفصيلي على الأقل'), false);
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                finish_reason: 'length',
                message: {
                  content: '### السؤال 1\nالإجابة الأولى هي كذا لأن السبب يرجع إلى',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      hitGeminiFallback = true;
      assert.ok(u.includes('models/gemini-3.5-flash-lite:generateContent'));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: '### السؤال 1\nالإجابة الكاملة للسؤال الأول.\n\n### السؤال 2\nالإجابة الكاملة للسؤال الثاني.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.equal(attemptedOrModels.includes('openrouter/free'), false);
  assert.deepEqual(attemptedOrModels, [
    'meta-llama/llama-3.3-70b-instruct:free',
    'google/gemma-3-27b-it:free',
    'qwen/qwen3-235b-a22b:free',
  ]);
  assert.equal(hitGeminiFallback, true);
  assert.equal(resFallbackAfterTruncation.model, 'gemini-3.5-flash-lite');
  assert.equal(resFallbackAfterTruncation.truncated, false);
  assert.ok(resFallbackAfterTruncation.text.includes('السؤال 2'));

  // Direct unit check on truncation helper
  assert.equal(
    isLikelyTruncatedOrIncompleteAnswer({
      text: '### السؤال 1\nالحل هو 5.',
      finishReason: 'stop',
      expectedQuestionCount: 2,
    }).incomplete,
    true
  );
});

test('SnapSolve server pipeline injects silent chronological verification rule, enables silent thinking on Gemini Direct, and blocks weak :free models from preempting Gemini or Llama-3.3-70B', async () => {
  // 1) buildOpenRouterPayload injects SNAP_SOLVE_VERIFICATION_SYSTEM_RULE on SnapSolve prompts without adding English letters
  const fastHistoryPayload = buildOpenRouterPayload({
    messages: [
      {
        role: 'system',
        content: `${STRICT_EGYPTIAN_ARABIC_ZERO_FOREIGN_RULE}\n\n### وضع الحل المختار: حل بسرعه`,
      },
      { role: 'user', content: 'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر ......' },
    ],
    maxTokens: 1200,
    enableWebsiteControl: false,
  });
  const sysPrompt = String(fastHistoryPayload.messages[0].content);
  assert.ok(sysPrompt.includes(SNAP_SOLVE_VERIFICATION_SYSTEM_RULE));
  assert.ok(sysPrompt.includes('سنفرو'));
  assert.ok(sysPrompt.includes('40 سفينة'));
  assert.ok(sysPrompt.includes('رمسيس الثالث'));
  assert.equal(/[A-Za-z]/.test(sysPrompt), false);

  // 2) Weak small :free model requested in settings (mistral-small-3.1-24b) NEVER preempts Gemini Direct (gemini-3.5-flash-lite)
  let capturedGeminiBody: Record<string, unknown> | null = null;
  const weakModelCalls: string[] = [];
  const resWeakOverride = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'gem-key',
    model: 'mistralai/mistral-small-3.1-24b-instruct:free',
    preferHighReasoning: true,
    maxTokens: 1200,
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: '### وضع الحل المختار: حل بسرعه' },
      { role: 'user', content: 'عرفت مصر الفرعونية الأساطيل البحرية لأول مرة في عصر بناة الأهرام' },
    ],
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      weakModelCalls.push(u);
      capturedGeminiBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  { thought: true, text: 'تحقق صامت: سنفرو أرسل 40 سفينة في الدولة القديمة.' },
                  { text: '**الإجابة النهائية:** (ب) بناة الأهرام.\n**التعليل:** أرسل الملك سنفرو أسطولاً من 40 سفينة لجلب خشب الأرز من فينيقيا.' },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.equal(weakModelCalls.length, 1);
  assert.ok(weakModelCalls[0].includes('models/gemini-3.5-flash-lite:generateContent'));
  const genCfg = (capturedGeminiBody as { generationConfig?: { thinkingConfig?: { thinkingLevel?: string }; maxOutputTokens?: number } } | null)?.generationConfig;
  assert.equal(genCfg?.thinkingConfig?.thinkingLevel, 'LOW');
  assert.ok((genCfg?.maxOutputTokens ?? 0) >= 2048);
  assert.equal(resWeakOverride.text.includes('تحقق صامت'), false);
  assert.ok(resWeakOverride.text.includes('بناة الأهرام'));

  // 3) Without Gemini key, weak small model STILL gets overridden to meta-llama/llama-3.3-70b-instruct:free first
  const noGeminiModels: string[] = [];
  const resLlamaPrimary = await callOpenRouterChat({
    apiKey: 'or-key',
    model: 'mistralai/mistral-small-3.1-24b-instruct:free',
    preferHighReasoning: true,
    maxTokens: 1200,
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: '### وضع الحل المختار: حل بسرعه' },
      { role: 'user', content: 'اختر الإجابة الصحيحة' },
    ],
    fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      noGeminiModels.push(body.model);
      return new Response(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '**الإجابة النهائية:** (ب) بناة الأهرام.' },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.deepEqual(noGeminiModels, ['meta-llama/llama-3.3-70b-instruct:free']);
  assert.equal(resLlamaPrimary.model, 'meta-llama/llama-3.3-70b-instruct:free');
});

test('detailed ("بالتفصيل") mode auto-sets max_tokens: 8192, prioritizes gemini-3.5-flash-lite or llama-3.3-70b-instruct:free, and preserves ASCII/Mermaid instructions', async () => {
  const detailedSystemPrompt =
    'وضع الشرح: "بالتفصيل"\nممنوع التلخيص السطحي أو اختصار الفقرات في سطر واحد! اشرح كل عنصر وكل فقرة في الدرس بالتفصيل الممل والعميق.\n5) رسم توضيحي ASCII / Mermaid بسيط.';

  // 1) buildOpenRouterPayload sets max_tokens=8192 by default for detailed mode and does not inject a conflicting Mermaid ban
  const payload = buildOpenRouterPayload({
    messages: [
      { role: 'system', content: detailedSystemPrompt },
      { role: 'user', content: 'اشرح الدرس الثالث في العلوم المتكاملة بالتفصيل' },
    ],
  });
  assert.equal(payload.max_tokens, 8192);
  assert.equal(String(payload.messages[0].content).includes('يُمنع تماماً استخدام صيغة mermaid'), false);

  // 2) With Gemini API key, detailed mode prioritizes gemini-3.5-flash-lite first with maxOutputTokens=8192 even if openrouter/free was selected
  let capturedGeminiUrl = '';
  let capturedGeminiMaxTokens = 0;
  const geminiRes = await callOpenRouterChat({
    apiKey: 'or-key',
    geminiApiKey: 'direct-gem-key',
    model: 'openrouter/free',
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: detailedSystemPrompt },
      { role: 'user', content: 'اشرح الضغط الجوي والرطوبة بالتفصيل الممل' },
    ],
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      capturedGeminiUrl = String(url);
      const parsed = JSON.parse(String(init?.body || '{}')) as {
        generationConfig?: { maxOutputTokens?: number };
      };
      capturedGeminiMaxTokens = parsed.generationConfig?.maxOutputTokens ?? 0;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [{ text: '## الشرح الفيزيائي العميق للضغط الجوي (Atmospheric Pressure)\nشرح شامل ومفصل.' }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.ok(capturedGeminiUrl.includes('models/gemini-3.5-flash-lite:generateContent'));
  assert.equal(capturedGeminiMaxTokens, 8192);
  assert.equal(geminiRes.model, 'gemini-3.5-flash-lite');

  // 3) Without Gemini key, detailed mode routes to meta-llama/llama-3.3-70b-instruct:free first with max_tokens=8192
  const attemptedModels: string[] = [];
  let capturedOrMaxTokens = 0;
  const llamaRes = await callOpenRouterChat({
    apiKey: 'or-key',
    model: 'openrouter/free',
    enableWebsiteControl: false,
    messages: [
      { role: 'system', content: detailedSystemPrompt },
      { role: 'user', content: 'اشرح الضغط الجوي والرطوبة بالتفصيل الممل' },
    ],
    fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as {
        model: string;
        max_tokens?: number;
      };
      attemptedModels.push(parsed.model);
      capturedOrMaxTokens = parsed.max_tokens ?? 0;
      return new Response(
        JSON.stringify({
          model: parsed.model,
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '## الشرح العلمي العميق\nشرح كامل للدرس.' },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.deepEqual(attemptedModels, ['meta-llama/llama-3.3-70b-instruct:free']);
  assert.equal(capturedOrMaxTokens, 8192);
  assert.equal(llamaRes.model, 'meta-llama/llama-3.3-70b-instruct:free');
});

test('buildOpenRouterPayload injects English citation/equation and diagram rules instead of Egyptian Arabic overrides when RESPONSE LANGUAGE: NATURAL ENGLISH is set', () => {
  const payload = buildOpenRouterPayload({
    messages: [
      {
        role: 'system',
        content: 'RESPONSE LANGUAGE: NATURAL ENGLISH ONLY.\nExplain Interior Angle Bisector in clear, natural English.',
      },
      { role: 'user', content: 'Explain Interior Angle Bisector thoroughly.' },
    ],
  });

  const sysText = String(payload.messages[0].content);
  assert.ok(sysText.includes(ENGLISH_CLEAN_CITATION_AND_EQUATION_RULE));
  assert.ok(sysText.includes(ENGLISH_VISUAL_DIAGRAM_RULE));
  assert.equal(sysText.includes(EGYPTIAN_ARABIC_SYSTEM_RULE), false);
  assert.equal(sysText.includes(VISUAL_DIAGRAM_SYSTEM_RULE), false);
});

test('applyEgyptianArabicSystemRule injects exact humanities terminology rule for strict Arabic script and philosophy prompts without Latin characters', async () => {
  const {
    HUMANITIES_TERM_ACCURACY_SYSTEM_RULE,
    applyEgyptianArabicSystemRule,
  } = await import('./openrouter.ts');

  assert.equal(/[A-Za-z]/.test(HUMANITIES_TERM_ACCURACY_SYSTEM_RULE), false);
  assert.ok(HUMANITIES_TERM_ACCURACY_SYSTEM_RULE.includes('القابلية للاستهواء'));
  assert.ok(HUMANITIES_TERM_ACCURACY_SYSTEM_RULE.includes('التعصب والتطرف'));

  const updated = applyEgyptianArabicSystemRule([
    {
      role: 'system',
      content:
        'المادة الحالية: الفلسفة والمنطق\nوضع الشرح: "اسكريبت"\nممنوع تماماً استخدام اللغة العربية الفصحى، وممنوع منعاً باتاً ونهائياً استخدام أي كلمات إنجليزية أو حروف لاتينية.',
    },
    { role: 'user', content: 'اكتب اسكريبت عن عوامل الوقوع في خطأ التفكير.' },
  ]);

  const sysContent = String(updated[0].content);
  assert.ok(sysContent.includes('القابلية للاستهواء'));
  assert.ok(sysContent.includes('التعصب والتطرف'));
  assert.equal(/[A-Za-z]/.test(sysContent), false);
});
