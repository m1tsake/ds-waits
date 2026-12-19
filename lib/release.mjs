// Accept only standalone instructions with a specific release phrase.
export function updateReleasePhrase(current, text) {
  const line = text.trim().replace(/[。！!，,]+$/u, '').trim();
  const match = /^(?:请)?(?:先别(?:回(?:答|复)?|说话)[，, ]*)?等我(?:说|发)(?:了)?[“「"]?(可以了|可以回答了|好了|说完了|发完了|结束)[”」"]?[，, ]*(?:你)?再(?:回(?:答|复)?|说话|说)(?:我)?$/u.exec(line);
  if (match) return match[1];
  if (current && (line === current || /^(?:我)?(?:说完了|发完了|好了|可以了)[，, ]*(?:你)?可以(?:回(?:答|复)?|说话|说)了?$/u.test(line)
    || /^(?:你)?(?:现在)?可以(?:回答|回复|说话|说)了$/u.test(line))) return null;
  return current;
}
