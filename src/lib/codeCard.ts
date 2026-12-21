export interface NormalizedCodeCard {
  language: string;
  code: string;
  input: string;
  output: string;
  complexity: string;
}

const META_LINE_RE = /^\s*(input|output|complexity)\s*[:=]\s*(.+)$/i;
const META_TOKEN_RE = /\b(input|output|complexity)\s*[:=]\s*("([^"]*)"|'([^']*)'|(\S+))/gi;

/**
 * Cleans a code block so the UI never shows raw tokens such as
 * "PYTHONINPUT", "INPUT:", "OUTPUT:", or "COMPLEXITY:" inside the code.
 * Those values move into the separate input/output/complexity fields.
 */
export function normalizeCodeBlock(raw: {
  language?: string;
  code: string;
  input?: string;
  output?: string;
  complexity?: string;
}): NormalizedCodeCard {
  let language = (raw.language || '').trim();
  const meta = {
    input: (raw.input || '').trim(),
    output: (raw.output || '').trim(),
    complexity: (raw.complexity || '').trim(),
  };
  const setMeta = (key: string, value: string | undefined) => {
    const k = key.toLowerCase() as keyof typeof meta;
    const v = (value || '').trim();
    if (k in meta && !meta[k] && v) meta[k] = v;
  };

  // Meta written inside the language part, e.g. `python input="5" output="10"`.
  let m: RegExpExecArray | null;
  META_TOKEN_RE.lastIndex = 0;
  while ((m = META_TOKEN_RE.exec(language))) {
    setMeta(m[1], m[3] ?? m[4] ?? m[5]);
  }
  // Remove the fence tokens before splitting glued names.
  META_TOKEN_RE.lastIndex = 0;
  language = language.replace(META_TOKEN_RE, ' ').replace(/["'`]/g, ' ').replace(/\s+/g, ' ').trim();
  // Glued text such as "PYTHONINPUT" or "pythonOUTPUT".
  const glued = language.match(/^([A-Za-z+#.]+?)(input|output|complexity)$/i);
  if (glued) {
    setMeta(glued[2], '');
    language = glued[1];
  }
  language = language
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/[`"]/g, '')
    .trim();

  let code = (raw.code || '').replace(/\r\n/g, '\n');
  code = code.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?\s*```\s*$/, '');

  const kept: string[] = [];
  for (const line of code.split('\n')) {
    const trimmed = line.trim();
    const metaLine = trimmed.match(META_LINE_RE);
    if (metaLine) {
      setMeta(metaLine[1], metaLine[2]);
      continue;
    }
    // A standalone language header line, such as "PYTHON", before the code.
    if (
      kept.length === 0 &&
      trimmed &&
      language &&
      trimmed.toUpperCase().replace(/[^A-Z0-9+#.]/g, '') ===
        language.toUpperCase().replace(/[^A-Z0-9+#.]/g, '')
    ) {
      continue;
    }
    kept.push(line);
  }

  // Remove trailing empty lines left after moving meta lines out.
  while (kept.length > 0 && !kept[kept.length - 1].trim()) kept.pop();
  // Trim a glued language word at the start of the first code line.
  if (kept.length > 0 && language) {
    const target = language.toUpperCase().replace(/[^A-Z0-9+#.]/g, '');
    const first = kept[0].trim().toUpperCase().replace(/[^A-Z0-9+#.]/g, '');
    if (target && first === target) kept.shift();
  }

  return {
    language: language || 'code',
    code: kept.join('\n').trim(),
    input: meta.input,
    output: meta.output,
    complexity: meta.complexity,
  };
}
