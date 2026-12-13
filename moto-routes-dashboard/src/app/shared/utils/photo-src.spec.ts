import { photoAt, srcsetFor } from './photo-src';

describe('photo-src', () => {
  const UNSPLASH = 'https://images.unsplash.com/photo-1?w=1600&q=75';
  const WIKIMEDIA = 'https://commons.wikimedia.org/wiki/Special:FilePath/Puerto.jpg?width=1600';

  it('cambia el ancho en las CDN del seed, con tope de 1920 en Wikimedia', () => {
    expect(photoAt(UNSPLASH, 160)).toBe('https://images.unsplash.com/photo-1?w=160&q=75');
    expect(photoAt(WIKIMEDIA, 2400)).toContain('width=1920');
  });

  it('cualquier otra URL se queda como está, y sin srcset', () => {
    expect(photoAt('https://ejemplo.com/foto.jpg', 160)).toBe('https://ejemplo.com/foto.jpg');
    expect(photoAt('/api/uploads/foto.jpg', 160)).toBe('/api/uploads/foto.jpg');
    expect(srcsetFor('https://ejemplo.com/foto.jpg', [640])).toBeNull();
    expect(srcsetFor(UNSPLASH, [640, 1200])).toContain('w=1200&q=75 1200w');
  });
});
