/// <reference types="vite/client" />
/// <reference path="../../preload/index.d.ts" />

declare module 'pdfjs-dist/web/pdf_viewer.mjs' {
  // O viewer do pdf.js é usado de forma dinâmica; tipamos só o que usamos em lib/pdf.ts.
  export const EventBus: any
  export const PDFLinkService: any
  export const PDFViewer: any
  export const PDFFindController: any
  export const LinkTarget: { NONE: number; SELF: number; BLANK: number; PARENT: number; TOP: number }
}
