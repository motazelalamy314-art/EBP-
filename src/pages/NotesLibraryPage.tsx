import React, { useMemo, useState } from 'react';
import {
  Search,
  Copy,
  Check,
  Download,
  Trash2,
  BookmarkCheck,
  FileOutput,
  KeyRound,
} from 'lucide-react';
import type { AppState, SavedNote, StudyModeId, SubjectId } from '../types/study';
import { STUDY_MODES, getSubjectDisplayName } from '../utils/studyLogic';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import type { SecretKeywordEntry } from '../utils/secretKeyword';

interface NotesLibraryPageProps {
  state: AppState;
  secretKeywords?: SecretKeywordEntry[];
  onDeleteSecretKeyword?: (entryId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onExportNote?: (noteId: string) => void;
}

export const NotesLibraryPage: React.FC<NotesLibraryPageProps> = ({
  state,
  secretKeywords = [],
  onDeleteSecretKeyword,
  onDeleteNote,
  onExportNote,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all');
  const [modeFilter, setModeFilter] = useState<StudyModeId | 'all'>('all');
  const [sectionTab, setSectionTab] = useState<'all' | 'secret_keywords' | 'notes'>('all');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    state.notes[0]?.id || null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.notes.filter((note) => {
      if (subjectFilter !== 'all' && note.subjectId !== subjectFilter) return false;
      if (modeFilter !== 'all' && note.modeId !== modeFilter) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.lessonTitle.toLowerCase().includes(q) ||
        note.branchTitle.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q)
      );
    });
  }, [state.notes, searchQuery, subjectFilter, modeFilter]);

  const filteredSecretKeywords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return secretKeywords.filter((entry) => {
      if (subjectFilter !== 'all' && entry.subjectId !== subjectFilter) return false;
      if (modeFilter !== 'all' && modeFilter !== 'detailed') return false;
      if (!q) return true;
      return (
        entry.phrase.toLowerCase().includes(q) ||
        entry.lessonTitle.toLowerCase().includes(q) ||
        entry.branchTitle.toLowerCase().includes(q) ||
        entry.subjectNameAr.toLowerCase().includes(q)
      );
    });
  }, [secretKeywords, searchQuery, subjectFilter, modeFilter]);

  const languageSchoolMode = state.settings.languageSchoolMode ?? true;

  const activeNote: SavedNote | null =
    filteredNotes.find((n) => n.id === selectedNoteId) || filteredNotes[0] || null;

  const getSubjectName = (id: SubjectId) => {
    const found = state.subjects.find((s) => s.id === id);
    return found ? getSubjectDisplayName(found, languageSchoolMode) : id;
  };
  const getModeLabel = (id: StudyModeId) =>
    STUDY_MODES.find((m) => m.id === id)?.label || id;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDownloadMarkdown = (note: SavedNote) => {
    const blob = new Blob([`# ${note.title}\n\n${note.content}`], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${note.lessonTitle.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_')}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const showKeywords = sectionTab === 'all' || sectionTab === 'secret_keywords';
  const showNotes = sectionTab === 'all' || sectionTab === 'notes';
  const totalVisible =
    (showKeywords ? filteredSecretKeywords.length : 0) +
    (showNotes ? filteredNotes.length : 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            مكتبة الملخصات المحفوظة
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            راجع كلمات السر المحفوظة تلقائياً من وضع «بالتفصيل» وكل الشروحات والاسكريبتات وبنوك الأسئلة التي حفظتها
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            data-testid="notes-tab-all"
            onClick={() => setSectionTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              sectionTab === 'all'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            الكل ({secretKeywords.length + state.notes.length})
          </button>
          <button
            type="button"
            data-testid="notes-tab-keywords"
            onClick={() => setSectionTab('secret_keywords')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              sectionTab === 'secret_keywords'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>كلمات السر ({secretKeywords.length})</span>
          </button>
          <button
            type="button"
            data-testid="notes-tab-notes"
            onClick={() => setSectionTab('notes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              sectionTab === 'notes'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            الملخصات ({state.notes.length})
          </button>
        </div>
      </header>

      {/* Search & Filter Toolbar */}
      <section className="interactive-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6 relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في كلمات السر أو عناوين ومحتوى الملخصات..."
            aria-label="بحث في الملخصات"
            className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value as SubjectId | 'all')}
            aria-label="تصفية حسب المادة"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">كل المواد</option>
            {state.subjects.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {getSubjectDisplayName(sub, languageSchoolMode)}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as StudyModeId | 'all')}
            aria-label="تصفية حسب وضع المذاكرة"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">كل الأوضاع</option>
            {STUDY_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {totalVisible === 0 && (
        <div className="interactive-card p-10 rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
          <BookmarkCheck className="w-9 h-9 text-indigo-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {secretKeywords.length === 0 && state.notes.length === 0
              ? 'مكتبة الملخصات فارغة حالياً'
              : 'لا توجد نتائج مطابقة للبحث'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {secretKeywords.length === 0 && state.notes.length === 0
              ? 'شغّل وضع «بالتفصيل» لتُحفظ «كلمة السر» لكل درس هنا تلقائياً، أو احفظ أي ملخص يدوياً من غرفة المذاكرة.'
              : 'جرب تغيير كلمات البحث أو إزالة الفلاتر.'}
          </p>
        </div>
      )}

      {/* Auto-Saved "كلمة السر" Section */}
      {showKeywords && filteredSecretKeywords.length > 0 && (
        <section
          aria-label="كلمات السر المحفوظة تلقائياً"
          data-testid="secret-keywords-library-section"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              <KeyRound className="w-5 h-5 text-amber-500 shrink-0" />
              <span>كلمات السر (محفوظة تلقائياً من وضع «بالتفصيل»)</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {filteredSecretKeywords.length}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredSecretKeywords.map((entry) => (
              <article
                key={entry.id}
                data-testid={`secret-keyword-item-${entry.id}`}
                className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-300 truncate">
                      {getSubjectName(entry.subjectId)}
                      {entry.branchTitle && entry.branchTitle !== 'عام'
                        ? ` · ${entry.branchTitle}`
                        : ''}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(entry.updatedAt || entry.createdAt).toLocaleDateString('ar-EG')}
                    </span>
                  </div>
                  <div
                    dir="auto"
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    {entry.lessonTitle}
                  </div>
                  <p
                    dir="auto"
                    className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-relaxed"
                  >
                    {entry.phrase}
                  </p>
                </div>

                <div className="pt-2 border-t border-amber-500/20 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(entry.id, entry.phrase)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-amber-500/30 text-slate-800 dark:text-slate-100 hover:border-amber-500/60 transition-colors"
                  >
                    {copiedId === entry.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === entry.id ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                  {onDeleteSecretKeyword && (
                    <button
                      type="button"
                      onClick={() => onDeleteSecretKeyword(entry.id)}
                      aria-label={`حذف كلمة السر لدرس ${entry.lessonTitle}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Existing Saved Notes Library */}
      {showNotes && filteredNotes.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Notes List */}
          <div className="lg:col-span-4 space-y-2.5">
            {filteredNotes.map((note) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <div
                  key={note.id}
                  className={`interactive-card w-full p-4 rounded-xl border transition-colors ${
                    isSelected
                      ? 'bg-indigo-600/10 border-indigo-500 text-slate-900 dark:text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-indigo-500/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedNoteId(note.id)}
                    className="w-full text-right focus:outline-none"
                  >
                    <div className="text-sm font-bold truncate">{note.title}</div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {getSubjectName(note.subjectId)} · {getModeLabel(note.modeId)}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                      {new Date(note.createdAt).toLocaleDateString('ar-EG')}
                    </div>
                  </button>
                  {onExportNote && (
                    <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/80 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onExportNote(note.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-600/10 transition-colors whitespace-nowrap"
                      >
                        <FileOutput className="w-3.5 h-3.5" />
                        <span>تصدير وطباعة</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Note Reader */}
          {activeNote && (
            <article className="interactive-card lg:col-span-8 p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    {activeNote.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {getSubjectName(activeNote.subjectId)} · {activeNote.branchTitle} ·{' '}
                    {getModeLabel(activeNote.modeId)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(activeNote.id, activeNote.content)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    {copiedId === activeNote.id ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedId === activeNote.id ? 'تم النسخ' : 'نسخ'}</span>
                  </button>

                  {onExportNote && (
                    <button
                      type="button"
                      onClick={() => onExportNote(activeNote.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                    >
                      <FileOutput className="w-4 h-4" />
                      <span>تصدير للطباعة / ملف</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadMarkdown(activeNote)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>تصدير Markdown</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteNote(activeNote.id)}
                    aria-label={`حذف ${activeNote.title}`}
                    className="p-2 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <MarkdownRenderer
                content={activeNote.content}
                sources={state.sources}
                subjectId={activeNote.subjectId}
                subjectNameAr={getSubjectName(activeNote.subjectId)}
              />
            </article>
          )}
        </div>
      )}
    </div>
  );
};
