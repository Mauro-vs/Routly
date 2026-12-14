import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ImagePreviewComponent } from './image-preview.component';

const SA_CALOBRA = 'https://images.unsplash.com/photo-1504360018049-b4a46e46e50e?w=1600';

describe('ImagePreviewComponent', () => {
  let fixture: ComponentFixture<ImagePreviewComponent>;
  const element = (): HTMLElement => fixture.nativeElement;

  async function render(url: string, alt = ''): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(ImagePreviewComponent);
    fixture.componentRef.setInput('url', url);
    fixture.componentRef.setInput('alt', alt);
    await fixture.whenStable();
  }

  async function fire(type: 'load' | 'error'): Promise<void> {
    element().querySelector('img')!.dispatchEvent(new Event(type));
    await fixture.whenStable();
  }

  it('sin una dirección https no enseña nada', async () => {
    await render('foto.jpg');
    expect(element().querySelector('figure')).toBeNull();
  });

  it('la foto con su crédito, si es de las nuestras, y sin aviso si tiene texto alternativo', async () => {
    await render(SA_CALOBRA, 'La carretera de Sa Calobra');
    await fire('load');
    expect(element().querySelector('a')?.textContent).toContain('Leonard von Bibra');
    expect(element().querySelector('.warn')).toBeNull();
  });

  it('avisa si falta el texto alternativo', async () => {
    await render(SA_CALOBRA, '  ');
    expect(element().querySelector('.warn')?.textContent).toContain('Sin texto alternativo');
  });

  it('si no carga, lo dice', async () => {
    await render('https://ejemplo.test/no-es-una-foto');
    await fire('error');
    expect(element().querySelector('img')).toBeNull();
    expect(element().textContent).toContain('no devuelve ninguna imagen');
  });
});
