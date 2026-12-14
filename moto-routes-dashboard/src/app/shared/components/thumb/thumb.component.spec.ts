import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ThumbComponent } from './thumb.component';

describe('ThumbComponent', () => {
  let fixture: ComponentFixture<ThumbComponent>;

  async function render(src: string | null): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(ThumbComponent);
    fixture.componentRef.setInput('src', src);
    fixture.componentRef.setInput('icon', 'path');
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  it('con foto la pide pequeña, y es decorativa', async () => {
    const element = await render('https://images.unsplash.com/photo-1?w=1600');
    const image = element.querySelector('img')!;
    expect(image.getAttribute('src')).toContain('w=160');
    expect(image.alt).toBe('');
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });

  it('sin foto, el icono de la colección', async () => {
    const element = await render(null);
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('ui-icon')).not.toBeNull();
  });

  it('si la foto no carga, también el icono; con otra foto se vuelve a intentar', async () => {
    const element = await render('https://ejemplo.test/rota.jpg');
    element.querySelector('img')!.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(element.querySelector('ui-icon')).not.toBeNull();

    fixture.componentRef.setInput('src', 'https://ejemplo.test/otra.jpg');
    await fixture.whenStable();
    expect(element.querySelector('img')).not.toBeNull();
  });
});
