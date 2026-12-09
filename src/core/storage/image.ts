import { BadRequestException } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { detectFileType } from './upload.js';

// Refuses decompression bombs: a few bytes that unpack into a huge picture.
const MAX_PIXELS = 40_000_000;

const open = (data: Buffer): Sharp =>
  // rotate() applies the EXIF orientation before the metadata is dropped.
  sharp(data, { limitInputPixels: MAX_PIXELS }).rotate();

/**
 * Re-encoding drops every metadata block sharp does not copy on purpose,
 * EXIF included: a phone writes there where the picture was taken.
 */
async function encode(image: Sharp): Promise<Buffer> {
  try {
    return await image.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch {
    throw new BadRequestException('Unreadable image');
  }
}

/** Profile photo: a 512 px square, cropped around the centre. */
export function toAvatar(data: Buffer): Promise<Buffer> {
  return encode(open(data).resize(512, 512, { fit: 'cover' }));
}

/** Visit photo: same shape, 1600 px on its longest side at most. */
export function toVisitPhoto(data: Buffer): Promise<Buffer> {
  return encode(
    open(data).resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }),
  );
}

export interface UploadedImage {
  buffer: Buffer;
  size: number;
}

/** Checks the upload is a JPEG or PNG by its bytes, then makes the profile photo. */
export function avatarFrom(file: UploadedImage | undefined): Promise<Buffer> {
  if (!file) throw new BadRequestException('file is required');
  const type = detectFileType(file.buffer);
  if (type !== 'image/jpeg' && type !== 'image/png')
    throw new BadRequestException('File must be a JPEG or PNG');
  return toAvatar(file.buffer);
}
