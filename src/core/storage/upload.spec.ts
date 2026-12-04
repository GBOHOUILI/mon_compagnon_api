import { detectFileType, MAX_UPLOAD_BYTES } from './upload.js';

describe('detectFileType', () => {
  it.each([
    [Buffer.from('%PDF-1.7\n1 0 obj'), 'application/pdf'],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg'],
    [
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
      'image/png',
    ],
  ])('detects %#', (data, type) => expect(detectFileType(data)).toBe(type));

  it.each([
    Buffer.from('<html><script>'),
    Buffer.from('MZ\x90\x00'),
    Buffer.alloc(0),
    Buffer.from('%PD'),
  ])('rejects %#', (data) => expect(detectFileType(data)).toBeNull());

  it('caps uploads at 5 MB', () =>
    expect(MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024));
});
