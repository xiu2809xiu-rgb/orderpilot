// A test stand-in for the reader's child: it takes the bytes and never answers.
process.once("message", () => {
  setInterval(() => undefined, 1_000);
});
