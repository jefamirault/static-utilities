// Runs one regex job at a time for the page (regex.js). The page stops this
// worker with terminate() if a job takes too long, which is the only way to
// interrupt a regex that is backtracking: the main thread can't.
importScripts('regexlib.js');

self.onmessage = function (e) {
  const job = e.data;
  let result;
  try {
    result = self.RegexLib.run(job);
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err) };
  }
  result.id = job.id;
  self.postMessage(result);
};
