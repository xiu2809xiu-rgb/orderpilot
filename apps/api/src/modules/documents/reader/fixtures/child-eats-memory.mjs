// A test stand-in for the reader's child: it fills its heap until the limit kills it.
process.once("message", () => {
  const kept = [];
  for (;;) kept.push(new Array(100_000).fill("x".repeat(64)));
});
