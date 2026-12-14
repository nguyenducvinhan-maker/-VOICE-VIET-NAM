/// <reference types="vite/client" />

declare module '@piper-phonemize' {
  export function createPiperPhonemize(moduleArg?: {
    print?: (line: string) => void;
    printErr?: (err: string) => void;
    locateFile?: (file: string) => string;
  }): Promise<{
    callMain: (args: string[]) => void;
  }>;
}
