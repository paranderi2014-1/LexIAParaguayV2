import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, FileText, Hash, Moon, ShieldCheck, Sun } from 'lucide-react';
import { legalService, type LegalDocumentPayload } from '../services/persistence';

export type LegalRoutePath = '/legal' | '/privacidad' | '/terminos' | '/aviso-ia';

interface LegalDocumentViewProps {
  routePath: LegalRoutePath;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNavigateRoute: (path: LegalRoutePath) => void;
  onBackHome: () => void;
}

interface ParsedHeading {
  id: string;
  level: number;
  text: string;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 70);
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)]+)\)|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyCounter++}`}
          className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] font-mono-tech text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (m) {
        nodes.push(
          <a
            key={`a-${keyCounter++}`}
            href={m[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2F5FFF] dark:text-[#E7C878] underline underline-offset-4 break-all"
          >
            {m[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleaned = token.replace(/[.,;:]$/, '');
      const trail = token.slice(cleaned.length);
      nodes.push(
        <a
          key={`u-${keyCounter++}`}
          href={cleaned}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#2F5FFF] dark:text-[#E7C878] underline underline-offset-4 break-all"
        >
          {cleaned}
        </a>
      );
      if (trail) nodes.push(trail);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function parseMarkdownBlocks(markdown: string): {
  headings: ParsedHeading[];
  elements: React.ReactNode[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const headings: ParsedHeading[] = [];
  const elements: React.ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      i += 1;
      continue;
    }

    // Separador horizontal
    if (/^-{3,}$/.test(line) || /^\*{3,}$/.test(line)) {
      elements.push(<hr key={`hr-${blockKey++}`} className="my-6 border-[var(--border)]" />);
      i += 1;
      continue;
    }

    // Encabezados
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const id = slugifyHeading(text) || `sec-${blockKey}`;
      if (level <= 3) {
        headings.push({ id, level, text });
      }
      if (level === 1) {
        elements.push(
          <h1
            key={`h-${blockKey++}`}
            id={id}
            className="scroll-mt-24 font-serif-display text-2xl sm:text-4xl font-semibold text-[var(--text)] mt-4 mb-3 leading-tight"
          >
            {renderInlineMarkdown(text)}
          </h1>
        );
      } else if (level === 2) {
        elements.push(
          <h2
            key={`h-${blockKey++}`}
            id={id}
            className="scroll-mt-24 font-serif-display text-xl sm:text-2xl font-semibold text-[var(--text)] mt-8 mb-3 pb-2 border-b border-[var(--border)]"
          >
            {renderInlineMarkdown(text)}
          </h2>
        );
      } else if (level === 3) {
        elements.push(
          <h3
            key={`h-${blockKey++}`}
            id={id}
            className="scroll-mt-24 font-serif-display text-lg font-semibold text-[var(--text)] mt-6 mb-2"
          >
            {renderInlineMarkdown(text)}
          </h3>
        );
      } else {
        elements.push(
          <h4
            key={`h-${blockKey++}`}
            id={id}
            className="scroll-mt-24 text-sm font-semibold text-[var(--text)] mt-4 mb-1.5"
          >
            {renderInlineMarkdown(text)}
          </h4>
        );
      }
      i += 1;
      continue;
    }

    // Citas en bloque
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`q-${blockKey++}`}
          className="my-4 pl-4 pr-3 py-3 rounded-r-xl border-l-4 border-[#D6B25E] bg-[var(--surface-2)] text-sm text-[var(--text-2)] leading-relaxed space-y-1.5"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInlineMarkdown(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Tablas Markdown
    if (line.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim())) {
      const headerCells = line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      i += 2; // saltar encabezado y separador
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        const rowCells = lines[i]
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
        bodyRows.push(rowCells);
        i += 1;
      }
      elements.push(
        <div
          key={`tbl-${blockKey++}`}
          className="my-4 overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]"
        >
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface)]">
                {headerCells.map((h, ci) => (
                  <th key={ci} className="px-3.5 py-2.5 font-semibold text-[var(--text)] whitespace-nowrap">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3.5 py-2.5 text-[var(--text-2)] align-top leading-relaxed">
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Listas con viñetas o numeradas
    if (/^[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      elements.push(
        <ul key={`ul-${blockKey++}`} className="my-3 pl-5 list-disc space-y-1.5 text-sm text-[var(--text-2)] leading-relaxed">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineMarkdown(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      elements.push(
        <ol key={`ol-${blockKey++}`} className="my-3 pl-5 list-decimal space-y-1.5 text-sm text-[var(--text-2)] leading-relaxed">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineMarkdown(it)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Párrafo estándar
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|[-*+]\s+|\d+\.\s+|>|-{3,}$|\*{3,}$)/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim()))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    elements.push(
      <p key={`p-${blockKey++}`} className="my-2.5 text-sm text-[var(--text-2)] leading-relaxed">
        {renderInlineMarkdown(paraLines.join(' '))}
      </p>
    );
  }

  return { headings, elements };
}

function findAnchorForRoute(routePath: LegalRoutePath, headings: ParsedHeading[]): string | null {
  if (routePath === '/legal') return null;
  const match = headings.find((h) => {
    const t = h.text.toLowerCase();
    if (routePath === '/privacidad') return t.includes('ii.') || t.includes('privacidad');
    if (routePath === '/aviso-ia') return t.includes('iii.') || t.includes('aviso legal');
    if (routePath === '/terminos') return t.includes('iv.') || t.includes('términos');
    return false;
  });
  return match?.id || null;
}

export const LegalDocumentView: React.FC<LegalDocumentViewProps> = ({
  routePath,
  theme,
  onToggleTheme,
  onNavigateRoute,
  onBackHome,
}) => {
  const [doc, setDoc] = useState<LegalDocumentPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    legalService
      .getDocument()
      .then((res) => {
        if (!active) return;
        setDoc(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Error cargando el marco legal.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const parsed = useMemo(
    () => (doc ? parseMarkdownBlocks(doc.markdown) : { headings: [], elements: [] }),
    [doc]
  );

  useEffect(() => {
    if (!doc || parsed.headings.length === 0) return;
    const targetId = findAnchorForRoute(routePath, parsed.headings);
    if (targetId) {
      setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [doc, routePath, parsed.headings]);

  const routeTabs: Array<{ path: LegalRoutePath; label: string }> = [
    { path: '/legal', label: 'Documento íntegro' },
    { path: '/privacidad', label: 'Política de Privacidad' },
    { path: '/aviso-ia', label: 'Aviso Legal de IA' },
    { path: '/terminos', label: 'Términos y Condiciones' },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] transition-colors">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1320px] px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--border-2)] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver</span>
            </button>
            <div className="min-w-0">
              <div className="font-serif-display text-lg font-semibold leading-none truncate">
                Marco Legal Integral · LexIAParaguay
              </div>
              <div className="text-[11px] font-mono-tech text-[var(--text-3)] mt-0.5 truncate">
                {doc ? `Versión ${doc.version} · ${doc.updatedLabel}` : 'Documento oficial de plataforma'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="h-10 w-10 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-center cursor-pointer shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-[#E7C878]" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] px-4 sm:px-6 py-6 space-y-5">
        {/* Accesos directos a secciones */}
        <div className="flex flex-wrap gap-2">
          {routeTabs.map((tab) => {
            const active = routePath === tab.path;
            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => onNavigateRoute(tab.path)}
                className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold border cursor-pointer transition whitespace-nowrap ${
                  active
                    ? 'bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F] border-[#0B1020] dark:border-[#D6B25E]'
                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {doc && (
          <div className="lex-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-2)]">
              <ShieldCheck className="w-4 h-4 lex-gold-text shrink-0" />
              <span>
                Texto íntegro oficial (sin edición ni recortes desde la interfaz). Fuente:{' '}
                <span className="font-mono-tech text-[var(--text)]">{doc.sourceFile}</span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono-tech text-[11px] text-[var(--text-3)] break-all">
              <Hash className="w-3.5 h-3.5 shrink-0" />
              <span>SHA-256: {doc.sha256}</span>
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-[270px_1fr] gap-6 items-start">
          {/* Índice navegable */}
          <aside className="lex-card rounded-[24px] p-4 lg:sticky lg:top-20 max-h-[75vh] overflow-y-auto space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-[var(--text-3)] pb-2 border-b border-[var(--border)]">
              <FileText className="w-3.5 h-3.5" />
              <span>Índice del documento</span>
            </div>
            <nav aria-label="Índice del Marco Legal" className="space-y-1">
              {parsed.headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() =>
                    document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--surface-2)] transition cursor-pointer ${
                    h.level === 1
                      ? 'font-semibold text-[var(--text)]'
                      : h.level === 2
                        ? 'font-medium text-[var(--text-2)] pl-3'
                        : 'text-[var(--text-3)] pl-5'
                  }`}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </aside>

          {/* Contenido íntegro renderizado de forma segura en JSX */}
          <article className="lex-card rounded-[28px] p-5 sm:p-8 min-w-0">
            {loading && (
              <div className="py-12 text-center text-sm text-[var(--text-2)]">
                Cargando Marco Legal Integral...
              </div>
            )}
            {error && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700 text-xs text-red-800 dark:text-red-200">
                {error}
              </div>
            )}
            {!loading && !error && <div className="max-w-none">{parsed.elements}</div>}
          </article>
        </div>
      </main>
    </div>
  );
};
