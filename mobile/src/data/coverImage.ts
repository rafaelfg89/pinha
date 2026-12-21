import { randomUUID } from 'expo-crypto'
import * as FS from 'expo-file-system/legacy'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'

// Foto da capa do livro de papel: da câmera ou da galeria. A imagem é
// recortada em 2:3 (formato de capa) pelo próprio seletor, reduzida para
// 600 px de largura e guardada na pasta do app — nada sai do aparelho.

export type CoverSource = 'camera' | 'library'

const COVER_WIDTH = 600

async function coversDir(): Promise<string> {
  const dir = `${FS.documentDirectory}covers/`
  const info = await FS.getInfoAsync(dir)
  if (!info.exists) await FS.makeDirectoryAsync(dir, { intermediates: true })
  return dir
}

export type PickCoverResult = { status: 'ok'; uri: string } | { status: 'canceled' } | { status: 'denied' }

export async function pickCover(source: CoverSource): Promise<PickCoverResult> {
  // A galeria usa o seletor de fotos do sistema, que só entrega a foto escolhida:
  // não precisa de permissão de acesso às fotos. Só a câmera pede permissão.
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return { status: 'denied' }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [2, 3], quality: 1 }
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options)
  if (res.canceled || !res.assets[0]) return { status: 'canceled' }
  const asset = res.assets[0]
  const ctx = ImageManipulator.manipulate(asset.uri)
  if (asset.width > COVER_WIDTH) ctx.resize({ width: COVER_WIDTH })
  const image = await ctx.renderAsync()
  const saved = await image.saveAsync({ compress: 0.82, format: SaveFormat.JPEG })
  const dest = `${await coversDir()}${randomUUID()}.jpg`
  await FS.moveAsync({ from: saved.uri, to: dest })
  return { status: 'ok', uri: dest }
}

/**
 * Baixa a capa do livro encontrado na busca e guarda no aparelho, para ela
 * aparecer sem internet. Sem capa ou com falha, devolve null: fica a cor de papel.
 */
export async function downloadCover(url: string): Promise<string | null> {
  const dest = `${await coversDir()}${randomUUID()}.jpg`
  try {
    const res = await FS.downloadAsync(url, dest)
    const info = await FS.getInfoAsync(dest)
    if (res.status === 200 && info.exists && info.size > 1000) return dest
  } catch {
    // sem internet no meio do caminho
  }
  await FS.deleteAsync(dest, { idempotent: true }).catch(() => {})
  return null
}

/**
 * Caminho atual da foto. No iOS a pasta do app muda de lugar a cada atualização,
 * então do valor gravado só o nome do arquivo é confiável.
 */
export function resolveCover(stored: string | null): string | null {
  const name = stored?.split('/').pop()
  return name ? `${FS.documentDirectory}covers/${name}` : null
}

/** Apaga uma foto de capa que saiu de uso (troca ou remoção). */
export function deleteCover(uri: string | null | undefined): void {
  if (!uri || !uri.includes('/covers/')) return
  void FS.deleteAsync(uri, { idempotent: true }).catch(() => {})
}
