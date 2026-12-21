import type { Catalog } from '../core'

// Diálogos nativos do Windows (processo main).
const pt = {
  'dialog.openPdf.title': 'Abrir PDF',
  'dialog.openPdf.filter': 'PDF',
  'dialog.importFolder.title': 'Importar todos os PDFs de uma pasta',
  'dialog.relocate.title': 'Localizar o arquivo PDF',
  'error.notSamePdf': 'Esse arquivo não é o mesmo PDF da biblioteca.',
  'error.docNotFound': 'Documento não encontrado',
  'error.fileTooLarge': 'Arquivo grande demais (> 1 GB)'
}

export const main: Catalog<typeof pt> = {
  'pt-BR': pt,
  en: {
    'dialog.openPdf.title': 'Open PDF',
    'dialog.openPdf.filter': 'PDF',
    'dialog.importFolder.title': 'Import every PDF in a folder',
    'dialog.relocate.title': 'Locate the PDF file',
    'error.notSamePdf': 'This file is not the same PDF as the one in your library.',
    'error.docNotFound': 'Document not found',
    'error.fileTooLarge': 'File too large (> 1 GB)'
  },
  es: {
    'dialog.openPdf.title': 'Abrir PDF',
    'dialog.openPdf.filter': 'PDF',
    'dialog.importFolder.title': 'Importar todos los PDF de una carpeta',
    'dialog.relocate.title': 'Buscar el archivo PDF',
    'error.notSamePdf': 'Este archivo no es el mismo PDF que el de la biblioteca.',
    'error.docNotFound': 'Documento no encontrado',
    'error.fileTooLarge': 'Archivo demasiado grande (> 1 GB)'
  }
}
