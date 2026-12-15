// Stands in for @tauri-apps/api/image: keeps only what the tests look at.
export const Image = {
  async new(rgba: Uint8Array, width: number, height: number) {
    // `close` lets go of the picture on the Rust side; here there is nothing to let go of.
    return { rgba, width, height, async close() {} };
  },
};
