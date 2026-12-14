// Stands in for @tauri-apps/api/image: keeps only what the tests look at.
export const Image = {
  async new(rgba: Uint8Array, width: number, height: number) {
    return { rgba, width, height };
  },
};
