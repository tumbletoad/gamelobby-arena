/**
 * Chrome tells times of the graphics card finer than 0.1 ms, and the name of the card on WebGPU, only with these. No player has them.
 * So they are for measurements alone, and whoever uses them says so in the output. Pictures and matches run in the browser as it is.
 */
export const precise = ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features']
