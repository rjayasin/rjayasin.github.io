// Runs /search-words/'s regex over the word list off the main thread. Some
// patterns, like (.*)*x, take practically forever on a single word, and a
// running regex can't be interrupted, so the page terminates this worker when
// a search takes too long.
let words = [];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A query that doesn't compile is matched literally rather than erroring.
function matcher(q) {
  try {
    return { re: new RegExp(q, 'i'), literal: false };
  } catch {
    return { re: new RegExp(escapeRe(q), 'i'), literal: true };
  }
}

// { words } sets the list; { q } answers with the indices of its matches.
onmessage = ({ data }) => {
  if (data.words) {
    words = data.words;
    postMessage({ ready: true });
    return;
  }
  const { re, literal } = matcher(data.q);
  const hits = [];
  for (let i = 0; i < words.length; i++) if (re.test(words[i])) hits.push(i);
  postMessage({ hits: Uint32Array.from(hits), literal });
};
