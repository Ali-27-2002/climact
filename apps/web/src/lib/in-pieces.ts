/** The host limits the size of an answer that is sent in one go. */
export function inPieces(text: string) {
  const bytes = new TextEncoder().encode(text);
  const size = 256 * 1024;
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(bytes.subarray(at, at + size));
      at += size;
      if (at >= bytes.length) controller.close();
    },
  });
}
