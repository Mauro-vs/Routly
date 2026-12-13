import { PhotoCredit, creditFor, creditLabel, photoById } from './photo-credit';
import { HOME_HERO_ID, PHOTO_CREDITS } from './photo-credits';

describe('photo-credit', () => {
  const unsplash = PHOTO_CREDITS.find((credit) => credit.source === 'unsplash') as PhotoCredit;
  const wikimedia = PHOTO_CREDITS.find((credit) => credit.source === 'wikimedia') as PhotoCredit;

  it('encuentra el crédito de una foto del seed pida el ancho que pida', () => {
    expect(creditFor(unsplash.url, PHOTO_CREDITS)).toBe(unsplash);
    expect(creditFor(`${unsplash.match}?w=640&q=75`, PHOTO_CREDITS)).toBe(unsplash);
    expect(creditFor(`${wikimedia.match}?width=320`, PHOTO_CREDITS)).toBe(wikimedia);
  });

  it('una foto que no es del seed, o sin url, no tiene crédito', () => {
    expect(creditFor('https://example.com/a.jpg', PHOTO_CREDITS)).toBeNull();
    expect(creditFor(null, PHOTO_CREDITS)).toBeNull();
  });

  it('el texto dice autor y fuente, y en las de Wikimedia también la licencia', () => {
    expect(creditLabel(unsplash)).toEqual({ text: `Foto: ${unsplash.author} · Unsplash`, href: unsplash.page });
    expect(creditLabel(wikimedia).text).toBe(`Foto: ${wikimedia.author} · Wikimedia Commons · ${wikimedia.license}`);
  });

  it('la foto del hero del Home está entre los créditos', () => {
    expect(photoById(HOME_HERO_ID, PHOTO_CREDITS).place).toBe('Sa Calobra, Mallorca');
    expect(() => photoById('no-existe', PHOTO_CREDITS)).toThrowError(/Unknown photo/);
  });
});
