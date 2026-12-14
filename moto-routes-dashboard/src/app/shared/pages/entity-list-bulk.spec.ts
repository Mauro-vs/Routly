import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';

import { BaseEntity } from '../../core/models/entity.model';
import { EntityStore } from '../../core/services/entity.store';
import { NotificationService } from '../../core/services/notification.service';
import { EntityListPage } from './entity-list-page';

const item = (id: string, isActive: boolean): BaseEntity => ({ _id: id, slug: id, isActive }) as BaseEntity;

/** Las acciones sobre las filas marcadas: son las de cada fila, una detrás de otra. */
describe('EntityListPage: selección múltiple', () => {
  let store: ReturnType<typeof fakeStore>;
  let notifications: jasmine.SpyObj<NotificationService>;

  function fakeStore() {
    return {
      ...jasmine.createSpyObj('store', ['loadPage', 'loadCounts', 'loadDeleted', 'setActive', 'remove']),
      labels: { singular: 'ruta', plural: 'rutas', gender: 'f' },
      displayName: (row: BaseEntity) => row._id,
      status: signal('all'),
      page: signal([item('a', true), item('b', false), item('c', false), item('fija', false)]),
      pageLoaded: signal(true),
      pageLoading: signal(false),
      pageError: signal(null),
      pageTotal: signal(4),
      counts: signal({ all: 4, active: 1, inactive: 3 }),
    };
  }

  @Component({ selector: 'test-bulk-list', template: '', changeDetection: ChangeDetectionStrategy.OnPush })
  class BulkListComponent extends EntityListPage<BaseEntity> {
    protected readonly store = store as unknown as EntityStore<BaseEntity, unknown>;

    protected override canToggle(row: BaseEntity): boolean {
      return row._id !== 'fija';
    }

    protected override canRemove(row: BaseEntity): boolean {
      return row._id !== 'fija';
    }

    pick(...ids: string[]): void {
      this.selection.set(new Set(ids));
    }

    picked(): string[] {
      return this.selectedRows().map((row) => row._id);
    }

    activate(): Promise<void> {
      return this.setSelectedActive(true);
    }

    removePicked(): Promise<void> {
      return this.removeSelected();
    }
  }

  function create(): BulkListComponent {
    const fixture = TestBed.createComponent(BulkListComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  beforeEach(() => {
    store = fakeStore();
    store['setActive'].and.resolveTo({ ok: true });
    store['remove'].and.resolveTo({ ok: true });
    notifications = jasmine.createSpyObj<NotificationService>('notifications', ['confirm', 'success', 'warning']);
    const router = jasmine.createSpyObj<Router>('router', ['navigate']);
    router.navigate.and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: NotificationService, useValue: notifications },
      ],
    });
  });

  it('activar solo toca las que hacen falta y las que se dejan', async () => {
    const page = create();
    page.pick('a', 'b', 'c', 'fija');
    await page.activate();

    expect(store['setActive'].calls.allArgs().map(([row]: [BaseEntity]) => row._id)).toEqual(['b', 'c']);
    expect(notifications.success).toHaveBeenCalledOnceWith('2 rutas activadas.');
    expect(page.picked()).toEqual([]);
  });

  it('eliminar pregunta una sola vez; si se dice que no, no se elimina nada', async () => {
    const page = create();
    page.pick('a', 'b');
    notifications.confirm.and.resolveTo(false);
    await page.removePicked();
    expect(store['remove']).not.toHaveBeenCalled();
    expect(page.picked()).toEqual(['a', 'b']);

    notifications.confirm.and.resolveTo(true);
    await page.removePicked();
    expect(notifications.confirm).toHaveBeenCalledTimes(2);
    expect(store['remove']).toHaveBeenCalledTimes(2);
  });

  it('solo cuentan las que han salido bien', async () => {
    const page = create();
    store['setActive'].and.returnValues(Promise.resolve({ ok: false }), Promise.resolve({ ok: true }));
    page.pick('b', 'c');
    await page.activate();
    expect(notifications.success).toHaveBeenCalledOnceWith('1 ruta activada.');
  });

  it('lo marcado en otra página no cuenta', () => {
    const page = create();
    page.pick('a', 'de-otra-pagina');
    expect(page.picked()).toEqual(['a']);
  });
});
