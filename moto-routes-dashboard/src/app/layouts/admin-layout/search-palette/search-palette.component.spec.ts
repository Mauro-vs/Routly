import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { GlobalSearchService, SearchGroup } from '../../../core/services/global-search.service';
import { SearchPaletteComponent } from './search-palette.component';

const GROUPS: SearchGroup[] = [
  { id: 'routes', failed: false, hits: [{ id: 'r1', title: 'Caminos de Mallorca', detail: '120 km', path: ['/routes', 'caminos-de-mallorca'] }] },
  { id: 'experiences', failed: false, hits: [] },
  { id: 'users', failed: false, hits: [{ id: 'u1', title: 'Marta Gil', detail: 'marta@routly.dev', path: ['/users', 'marta-gil'] }] },
  { id: 'sales', failed: true, hits: [] },
];

describe('SearchPaletteComponent', () => {
  let fixture: ComponentFixture<SearchPaletteComponent>;
  let api: jasmine.SpyObj<GlobalSearchService>;
  const element = (): HTMLElement => fixture.nativeElement;
  const dialog = (): HTMLDialogElement => element().querySelector('dialog')!;
  const input = (): HTMLInputElement => element().querySelector('input')!;

  beforeEach(async () => {
    // Un aviso que haya dejado abierto otro spec: con uno delante, Ctrl+K no hace nada
    document.querySelectorAll('.swal2-container').forEach((alert) => alert.remove());
    api = jasmine.createSpyObj<GlobalSearchService>('api', ['search']);
    api.search.and.resolveTo(GROUPS);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: GlobalSearchService, useValue: api }],
    });
    fixture = TestBed.createComponent(SearchPaletteComponent);
    await fixture.whenStable();
  });

  afterEach(() => dialog().close());

  async function type(text: string): Promise<void> {
    input().value = text;
    input().dispatchEvent(new Event('input'));
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 400));
    await fixture.whenStable();
  }

  async function press(key: string): Promise<void> {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await fixture.whenStable();
  }

  it('Ctrl+K lo abre y lo cierra', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true }));
    expect(dialog().open).toBeTrue();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true }));
    expect(dialog().open).toBeFalse();
  });

  it('con una letra no busca; con dos, una sola vez al dejar de escribir', async () => {
    fixture.componentInstance.open();
    await type('m');
    expect(api.search).not.toHaveBeenCalled();
    await type('ma');
    expect(api.search).toHaveBeenCalledOnceWith('ma');
  });

  it('solo las secciones con algo, y dice cuál no ha respondido', async () => {
    fixture.componentInstance.open();
    await type('ma');
    const names = Array.from(element().querySelectorAll('[role="group"]')).map((group) => group.getAttribute('aria-label'));
    expect(names).toEqual(['Rutas', 'Usuarios']);
    expect(element().querySelector('[role="status"]')?.textContent).toBe('2 resultados');
    expect(element().querySelector('.warn')?.textContent).toContain('Ventas');
  });

  it('las flechas eligen e Intro abre el elegido', async () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.open();
    await type('ma');
    expect(input().getAttribute('aria-activedescendant')).toBe('hit-r1');
    await press('ArrowDown');
    expect(element().querySelector('[aria-selected="true"]')?.textContent).toContain('Marta Gil');
    await press('Enter');
    expect(navigate).toHaveBeenCalledOnceWith(['/users', 'marta-gil']);
    expect(dialog().open).toBeFalse();
  });
});
