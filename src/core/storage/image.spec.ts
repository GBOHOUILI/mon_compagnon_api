import sharp from 'sharp';
import { toAvatar, toVisitPhoto } from './image.js';

/** A real photo as a phone writes it: EXIF with a GPS position. */
const phonePhoto = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: '#d9a441' },
  })
    .jpeg()
    .withExif({
      IFD0: { Make: 'Phone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '6/1 21/1 0/1' },
    })
    .toBuffer();

describe('image', () => {
  it('a profile photo becomes a 512 px JPEG square without metadata', async () => {
    const input = await phonePhoto(1200, 800);
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const out = await toAvatar(input);
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 512, height: 512 });
    expect(meta.exif).toBeUndefined();
  });

  it('a visit photo keeps its shape, at most 1600 px, without metadata', async () => {
    const out = await toVisitPhoto(await phonePhoto(3000, 2000));
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 1600, height: 1067 });
    expect(meta.exif).toBeUndefined();
  });

  it('a small visit photo is not enlarged', async () => {
    const meta = await sharp(
      await toVisitPhoto(await phonePhoto(640, 480)),
    ).metadata();
    expect(meta).toMatchObject({ width: 640, height: 480 });
  });

  it('bytes that only look like an image are refused', async () => {
    const fake = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
    await expect(toAvatar(fake)).rejects.toThrow('Unreadable image');
  });
});
