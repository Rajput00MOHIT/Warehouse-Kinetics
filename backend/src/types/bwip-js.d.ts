declare module 'bwip-js' {
  interface BwipOptions {
    bcid: string;
    text: string;
    scale?: number;
    height?: number;
    includetext?: boolean;
    textxalign?: string;
    paddingwidth?: number;
    paddingheight?: number;
    backgroundcolor?: string;
  }

  const bwipjs: {
    toSVG(options: BwipOptions): string;
    toBuffer(options: BwipOptions): Promise<Buffer>;
  };
  export default bwipjs;
}
