import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { PosAppError } from './errors';

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function saveAndShareBinaryFile(input: {
  fileName: string;
  base64Data: string;
  title: string;
  text?: string;
}): Promise<string> {
  try {
    const path = `exports/${input.fileName}`;
    await Filesystem.writeFile({
      path,
      data: input.base64Data,
      directory: Directory.Data,
      recursive: true
    });
    const { uri } = await Filesystem.getUri({
      path,
      directory: Directory.Data
    });
    try {
      await Share.share({
        title: input.title,
        text: input.text ?? input.title,
        url: uri,
        dialogTitle: input.title
      });
    } catch {
      // User may dismiss share sheet; file is still saved in app-private storage
    }
    return uri;
  } catch (err) {
    throw new PosAppError(
      'storage',
      'Failed to save or share exported file on Android.',
      err instanceof Error ? err.message : String(err)
    );
  }
}

export async function writeAppTextFile(path: string, content: string): Promise<string> {
  try {
    await Filesystem.writeFile({
      path,
      data: content,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true
    });
    const { uri } = await Filesystem.getUri({
      path,
      directory: Directory.Data
    });
    return uri;
  } catch (err) {
    throw new PosAppError(
      'storage',
      'Failed to write file to local Android storage.',
      err instanceof Error ? err.message : String(err)
    );
  }
}

export async function readAppTextFile(path: string): Promise<string> {
  try {
    const res = await Filesystem.readFile({
      path,
      directory: Directory.Data,
      encoding: Encoding.UTF8
    });
    if (typeof res.data !== 'string') {
      throw new PosAppError('storage', 'Backup file format is unreadable.');
    }
    return res.data;
  } catch (err) {
    if (err instanceof PosAppError) throw err;
    throw new PosAppError(
      'storage',
      'Failed to read file from local Android storage.',
      err instanceof Error ? err.message : String(err)
    );
  }
}
