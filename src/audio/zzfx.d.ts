declare module 'zzfx' {
  export const ZZFX: {
    sampleRate: number;
    audioContext: AudioContext;
    buildSamples(...recipe: number[]): Float32Array;
  };
}
