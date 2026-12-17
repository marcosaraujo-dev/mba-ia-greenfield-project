import { buildAttachmentDisposition } from './content-disposition.util';

describe('buildAttachmentDisposition', () => {
  it('should keep a plain ASCII name', () => {
    expect(buildAttachmentDisposition('aula.mp4')).toBe(
      `attachment; filename="aula.mp4"; filename*=UTF-8''aula.mp4`,
    );
  });

  it('should provide an ASCII fallback and UTF-8 encoding for accents', () => {
    const header = buildAttachmentDisposition('Introdução à vida.mp4');

    expect(header).toContain('filename="Introducao a vida.mp4"');
    expect(header).toContain(
      `filename*=UTF-8''Introdu%C3%A7%C3%A3o%20%C3%A0%20vida.mp4`,
    );
  });

  it('should strip quotes, backslashes and control characters', () => {
    const header = buildAttachmentDisposition('a"b\\c\r\nd.mp4');

    expect(header).toBe(
      `attachment; filename="abcd.mp4"; filename*=UTF-8''abcd.mp4`,
    );
  });

  it('should encode RFC 5987 reserved characters', () => {
    expect(buildAttachmentDisposition("it's (1).mp4")).toContain(
      `filename*=UTF-8''it%27s%20%281%29.mp4`,
    );
  });

  it('should fall back to a default name when nothing is left', () => {
    expect(buildAttachmentDisposition('""')).toContain('filename="video"');
  });
});
