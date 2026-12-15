function normalizeName(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|miss|shri|smt|kumari|dr)\b\.?/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function computeNameMatchScore(submittedName, documentName) {
  const a = normalizeName(submittedName);
  const b = normalizeName(documentName);
  if (!a || !b) {
    return { compared: false, score: null, matched: true };
  }
  if (a === b) {
    return { compared: true, score: 100, matched: true };
  }

  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = b.split(' ').filter(Boolean);
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const smaller = tokensA.length <= tokensB.length ? tokensA : tokensB;
  const largerSet = tokensA.length <= tokensB.length ? setB : setA;

  if (smaller.length > 0 && smaller.every((t) => largerSet.has(t))) {
    return { compared: true, score: 90, matched: true };
  }

  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  const score = Math.max(0, Math.round((1 - dist / maxLen) * 100));
  return { compared: true, score, matched: score >= 70 };
}

function extractNormalizedDate(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const yyyy = val.getUTCFullYear();
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(val.getUTCDate()).padStart(2, '0');
    return { full: `${yyyy}-${mm}-${dd}`, year: String(yyyy) };
  }
  const s = String(val).trim().split('T')[0];
  const ymd = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(s);
  if (ymd) return { full: `${ymd[1]}-${ymd[2]}-${ymd[3]}`, year: ymd[1] };
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (dmy) return { full: `${dmy[3]}-${dmy[2]}-${dmy[1]}`, year: dmy[3] };
  const yob = /^(\d{4})$/.exec(s);
  if (yob) return { full: null, year: yob[1] };
  return null;
}

function doDatesMatch(submittedDob, documentDob) {
  const a = extractNormalizedDate(submittedDob);
  const b = extractNormalizedDate(documentDob);
  if (!a || !b) {
    return { compared: false, matched: true };
  }
  if (a.full && b.full) {
    return { compared: true, matched: a.full === b.full };
  }
  return { compared: true, matched: a.year === b.year };
}

module.exports = {
  computeNameMatchScore,
  doDatesMatch,
  extractNormalizedDate
};
