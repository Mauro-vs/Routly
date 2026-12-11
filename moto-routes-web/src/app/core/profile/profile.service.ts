import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService, PROFILE_URL } from '../api/api.service';
import { MyProfile, ProfilePatch } from './profile.models';

/**
 * Las llamadas de mi perfil, sin estado (/api/profile/me). Las usa ProfileStore. La API responde el
 * usuario sin { data }.
 */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  me(signal?: AbortSignal): Promise<MyProfile> {
    return this.api.get<MyProfile>(`${PROFILE_URL}/me`, {}, { signal });
  }

  update(patch: ProfilePatch): Promise<MyProfile> {
    return this.api.patch<MyProfile>(`${PROFILE_URL}/me`, patch);
  }

  /** "Descargar mis datos": el JSON tal cual, para guardarlo como archivo */
  exportMine(): Promise<Blob> {
    return firstValueFrom(this.http.get(`${PROFILE_URL}/me/export`, { responseType: 'blob' }));
  }
}
