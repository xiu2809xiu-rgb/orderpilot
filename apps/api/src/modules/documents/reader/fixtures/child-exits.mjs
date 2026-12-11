// A test stand-in for the reader's child: it leaves without an answer.
process.once("message", () => {
  process.exit(3);
});
