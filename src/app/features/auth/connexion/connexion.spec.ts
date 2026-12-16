import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../../environments/environment';
import { environment as environmentProd } from '../../../../environments/environment.prod';
import { routes } from '../../../app.routes';
import { inviteGuard, redirectionExterneGuard } from '../../../core/guards/auth.guards';
import { authInterceptor } from '../../../core/interceptors/auth.interceptor';
import { ConnexionResponse } from '../../../core/models/auth.model';
import {
  NAVIGATION_EXTERNE,
  redirectionAutorisee,
} from '../../../core/services/redirection-externe.service';
import { ChangerMotDePasse } from '../changer-mot-de-passe/changer-mot-de-passe';
import { Connexion } from './connexion';

const URL_AUTH = `${environment.api.auth}/api/auth`;
const CALLBACK = 'https://samu360-d24d0.web.app/auth/callback';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

function reponseConnexion(motDePasseTemporaire = false): ConnexionResponse {
  return {
    accessToken: JWT,
    type: 'Bearer',
    expireDansSecondes: 3600,
    utilisateurId: 'u-1',
    email: 'medecin@proxymed.fr',
    role: 'MEDECIN_JUNIOR',
    motDePasseTemporaire,
  };
}

describe('Connexion : redirection vers une application partenaire (redirect_uri)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let navigateByUrl: ReturnType<typeof vi.spyOn>;
  let naviguerExterne: ReturnType<typeof vi.fn>;
  let consoleLog: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    sessionStorage.clear();
    naviguerExterne = vi.fn();
    consoleLog = vi.spyOn(console, 'log');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'connexion', component: Connexion },
          { path: 'changer-mot-de-passe', component: ChangerMotDePasse },
        ]),
        { provide: NAVIGATION_EXTERNE, useValue: naviguerExterne },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    http.verify();
    expect(consoleLog).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Ouvre /connexion avec la query string donnee, puis espionne la navigation interne. */
  async function ouvrir(query = ''): Promise<void> {
    await harness.navigateByUrl(`/connexion${query}`);
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  }

  function saisir(nom: string, valeur: string): void {
    const champ = (harness.routeNativeElement as HTMLElement).querySelector<HTMLInputElement>(
      `input[formcontrolname="${nom}"]`,
    )!;
    champ.value = valeur;
    champ.dispatchEvent(new Event('input'));
  }

  function soumettre(): void {
    (harness.routeNativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button[type="submit"]')!
      .click();
    harness.detectChanges();
  }

  function seConnecter(motDePasseTemporaire = false): void {
    saisir('email', 'medecin@proxymed.fr');
    saisir('motDePasse', 'secret123');
    soumettre();
    http.expectOne(`${URL_AUTH}/connexion`).flush(reponseConnexion(motDePasseTemporaire));
    http.expectOne(`${URL_AUTH}/moi`).flush({
      id: 'u-1',
      email: 'medecin@proxymed.fr',
      nomComplet: 'Dr Test',
      role: 'MEDECIN_JUNIOR',
      actif: true,
      motDePasseTemporaire,
      dateCreation: '',
    });
    harness.detectChanges();
  }

  it('adresse autorisee : redirige avec le badge dans le fragment, jamais dans la query', async () => {
    await ouvrir(`?redirect_uri=${encodeURIComponent(CALLBACK)}`);
    seConnecter();

    expect(naviguerExterne).toHaveBeenCalledTimes(1);
    const url = naviguerExterne.mock.calls[0][0] as string;
    expect(url).toBe(`${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=3600`);
    expect(new URL(url).search).toBe('');
    expect(navigateByUrl).not.toHaveBeenCalled();
    // Rien de reste en attente, et pas de badge dans l'adresse de notre site.
    expect(sessionStorage.getItem('proxymed.redirection-externe')).toBeNull();
    expect(TestBed.inject(Router).url).not.toContain(JWT);
  });

  it('adresse autorisee de developpement (localhost:4200) : redirige', async () => {
    await ouvrir(`?redirect_uri=${encodeURIComponent('http://localhost:4200/auth/callback')}`);
    seConnecter();
    expect(naviguerExterne).toHaveBeenCalledWith(
      `http://localhost:4200/auth/callback#access_token=${JWT}&token_type=Bearer&expires_in=3600`,
    );
  });

  it.each([
    ['autre chemin', 'https://samu360-d24d0.web.app/auth/callback/autre'],
    ['chemin parent', 'https://samu360-d24d0.web.app/auth'],
    ['barre finale', 'https://samu360-d24d0.web.app/auth/callback/'],
    ['query ajoutee', 'https://samu360-d24d0.web.app/auth/callback?x=1'],
    ['fragment ajoute', 'https://samu360-d24d0.web.app/auth/callback#x'],
    ['http au lieu de https', 'http://samu360-d24d0.web.app/auth/callback'],
    ['sous-domaine voisin', 'https://evil.samu360-d24d0.web.app/auth/callback'],
    ['domaine voisin', 'https://samu360-d24d0.web.app.evil.com/auth/callback'],
    ['port different', 'https://samu360-d24d0.web.app:8443/auth/callback'],
    ['port localhost different', 'http://localhost:4201/auth/callback'],
    ['majuscules', 'https://SAMU360-d24d0.web.app/auth/callback'],
    ['schema javascript:', 'javascript:alert(1)'],
    ['schema javascript: deguise', `javascript://${CALLBACK}`],
    ['//evil.com', '//evil.com'],
    ['//evil.com avec chemin', '//evil.com/auth/callback'],
    ['identifiants @evil.com', 'https://samu360-d24d0.web.app@evil.com/auth/callback'],
    ['espace avant', ` ${CALLBACK}`],
    ['vide', ''],
  ])('adresse refusee (%s) : pas de redirection, comportement normal', async (_cas, adresse) => {
    await ouvrir(`?redirect_uri=${encodeURIComponent(adresse)}`);
    seConnecter();

    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/junior');
    // Aucun message qui revele la liste blanche.
    expect((harness.routeNativeElement as HTMLElement).querySelector('app-encadre')).toBeNull();
  });

  it('redirect_uri repete (meme autorise) : pas de redirection', async () => {
    const valeur = encodeURIComponent(CALLBACK);
    await ouvrir(`?redirect_uri=${valeur}&redirect_uri=${valeur}`);
    seConnecter();
    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/junior');
  });

  it('sans parametre : connexion normale, identique a avant', async () => {
    await ouvrir();
    seConnecter();
    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/junior');
  });

  it("sans parametre : une ancienne demande restee en stockage n'est pas utilisee", async () => {
    sessionStorage.setItem('proxymed.redirection-externe', CALLBACK);
    await ouvrir();
    seConnecter();
    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/junior');
  });

  it('mot de passe temporaire : redirection seulement apres le changement', async () => {
    await ouvrir(`?redirect_uri=${encodeURIComponent(CALLBACK)}`);
    seConnecter(true);

    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/changer-mot-de-passe');

    navigateByUrl.mockRestore();
    await harness.navigateByUrl('/changer-mot-de-passe');
    saisir('ancienMotDePasse', 'secret123');
    saisir('nouveauMotDePasse', 'nouveau-secret');
    saisir('confirmation', 'nouveau-secret');
    vi.setSystemTime(new Date('2026-12-16T10:05:00Z'));
    soumettre();
    expect(naviguerExterne).not.toHaveBeenCalled();
    http
      .expectOne(`${URL_AUTH}/changer-mot-de-passe`)
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(naviguerExterne).toHaveBeenCalledWith(
      `${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=3300`,
    );
  });

  it('mot de passe temporaire sans redirect_uri : retour a l’accueil apres le changement', async () => {
    await ouvrir();
    seConnecter(true);
    expect(navigateByUrl).toHaveBeenCalledWith('/changer-mot-de-passe');

    navigateByUrl.mockRestore();
    await harness.navigateByUrl('/changer-mot-de-passe');
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    saisir('ancienMotDePasse', 'secret123');
    saisir('nouveauMotDePasse', 'nouveau-secret');
    saisir('confirmation', 'nouveau-secret');
    soumettre();
    http
      .expectOne(`${URL_AUTH}/changer-mot-de-passe`)
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/junior');
  });
});

@Component({ template: '<p>accueil</p>' })
class AccueilFactice {}

describe('Connexion : utilisateur deja connecte arrivant avec redirect_uri', () => {
  const DEBUT = new Date('2026-12-16T10:00:00Z').getTime();
  let harness: RouterTestingHarness;
  let http: HttpTestingController | undefined;
  let router: Router;
  let naviguerExterne: ReturnType<typeof vi.fn>;
  let consoleLog: ReturnType<typeof vi.spyOn>;

  /** Session deja ouverte dans l'onglet (restauree par AuthService au demarrage). */
  function sessionExistante(expireDansSecondes: number, motDePasseTemporaire = false): void {
    sessionStorage.setItem(
      'proxymed.session',
      JSON.stringify({
        badge: JWT,
        role: 'MEDECIN_JUNIOR',
        email: 'medecin@proxymed.fr',
        expireLe: DEBUT + expireDansSecondes * 1000,
        motDePasseTemporaire,
      }),
    );
  }

  async function demarrer(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        // Memes gardes que la vraie route /connexion (verifie plus bas).
        provideRouter([
          {
            path: 'connexion',
            canActivate: [redirectionExterneGuard, inviteGuard],
            component: Connexion,
          },
          { path: 'changer-mot-de-passe', component: ChangerMotDePasse },
          { path: 'junior', component: AccueilFactice },
        ]),
        { provide: NAVIGATION_EXTERNE, useValue: naviguerExterne },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DEBUT);
    sessionStorage.clear();
    naviguerExterne = vi.fn();
    consoleLog = vi.spyOn(console, 'log');
  });

  afterEach(() => {
    http?.verify();
    expect(consoleLog).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('la vraie route /connexion utilise la garde de redirection avant inviteGuard', () => {
    const connexion = routes.find((r) => r.path === 'connexion')!;
    expect(connexion.canActivate).toEqual([redirectionExterneGuard, inviteGuard]);
  });

  it('adresse autorisee : redirection immediate avec le badge dans le fragment', async () => {
    sessionExistante(1800);
    await demarrer();
    vi.setSystemTime(DEBUT + 600_000);

    await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent(CALLBACK)}`);

    expect(naviguerExterne).toHaveBeenCalledTimes(1);
    expect(naviguerExterne).toHaveBeenCalledWith(
      `${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=1200`,
    );
    // Navigation interne annulee : ni la page de connexion ni l'accueil, aucun appel serveur.
    expect(router.url).not.toContain('junior');
    expect(router.url).not.toContain(JWT);
    expect(sessionStorage.getItem('proxymed.redirection-externe')).toBeNull();
  });

  it.each([
    ['autre chemin', 'https://samu360-d24d0.web.app/auth/callback/autre'],
    ['http au lieu de https', 'http://samu360-d24d0.web.app/auth/callback'],
    ['sous-domaine voisin', 'https://evil.samu360-d24d0.web.app/auth/callback'],
    ['port different', 'https://samu360-d24d0.web.app:8443/auth/callback'],
    ['schema javascript:', 'javascript:alert(1)'],
    ['//evil.com', '//evil.com'],
  ])('adresse refusee (%s) : comportement actuel, renvoi vers l’accueil', async (_cas, adresse) => {
    sessionExistante(1800);
    await demarrer();

    await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent(adresse)}`);

    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(router.url).toBe('/junior');
  });

  it('sans parametre : comportement actuel, renvoi vers l’accueil', async () => {
    sessionExistante(1800);
    await demarrer();
    await harness.navigateByUrl('/connexion');
    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(router.url).toBe('/junior');
  });

  it('mot de passe temporaire : changement exige, puis redirection', async () => {
    sessionExistante(1800, true);
    await demarrer();

    await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent(CALLBACK)}`);
    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(router.url).toBe('/changer-mot-de-passe');

    const page = harness.routeNativeElement as HTMLElement;
    for (const [nom, valeur] of [
      ['ancienMotDePasse', 'secret123'],
      ['nouveauMotDePasse', 'nouveau-secret'],
      ['confirmation', 'nouveau-secret'],
    ]) {
      const champ = page.querySelector<HTMLInputElement>(`input[formcontrolname="${nom}"]`)!;
      champ.value = valeur;
      champ.dispatchEvent(new Event('input'));
    }
    page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http!
      .expectOne(`${URL_AUTH}/changer-mot-de-passe`)
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(naviguerExterne).toHaveBeenCalledWith(
      `${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=1800`,
    );
  });

  it('session expiree au demarrage : page de connexion, pas de redirection avant reconnexion', async () => {
    sessionExistante(-60);
    await demarrer();

    await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent(CALLBACK)}`);

    expect(naviguerExterne).not.toHaveBeenCalled();
    expect(router.url).toContain('/connexion');
    expect(sessionStorage.getItem('proxymed.session')).toBeNull();
    // L'adresse reste en attente pour la connexion qui suit.
    expect(sessionStorage.getItem('proxymed.redirection-externe')).toBe(CALLBACK);
  });

  it('session expiree en memoire (minuterie pas encore passee) : aucun badge expire envoye', async () => {
    sessionExistante(60);
    await demarrer();
    vi.setSystemTime(DEBUT + 120_000);

    await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent(CALLBACK)}`);

    expect(naviguerExterne).not.toHaveBeenCalled();
  });
});

describe('Liste blanche des adresses de retour', () => {
  it('developpement : localhost:4200 et SAMU, exactement', () => {
    expect(environment.redirectionsAutorisees).toEqual([
      'http://localhost:4200/auth/callback',
      'https://samu360-d24d0.web.app/auth/callback',
    ]);
  });

  it('production : uniquement le callback SAMU en https', () => {
    expect(environmentProd.redirectionsAutorisees).toEqual([
      'https://samu360-d24d0.web.app/auth/callback',
    ]);
  });

  it('refuse les valeurs non textuelles', () => {
    expect(redirectionAutorisee(null)).toBe(false);
    expect(redirectionAutorisee(undefined)).toBe(false);
    expect(redirectionAutorisee([CALLBACK])).toBe(false);
  });
});
