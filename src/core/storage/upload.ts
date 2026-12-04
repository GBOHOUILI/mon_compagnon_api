export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type UploadType = 'application/pdf' | 'image/jpeg' | 'image/png';

const SIGNATURES: [UploadType, number[]][] = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]], // %PDF-
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
];

/** Reads the type from the file's first bytes: the client's name and Content-Type are not trusted. */
export function detectFileType(data: Buffer): UploadType | null {
  for (const [type, signature] of SIGNATURES) {
    if (
      data.length >= signature.length &&
      signature.every((byte, i) => data[i] === byte)
    )
      return type;
  }
  return null;
}
