import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../../environments/environment';
import { routes } from '../../../app.routes';
import { inviteGuard, redirectionExterneGuard } from '../../../core/guards/auth.guards';
import { authInterceptor } from '../../../core/interceptors/auth.interceptor';
import { NAVIGATION_EXTERNE } from '../../../core/services/redirection-externe.service';
import { Connexion } from '../connexion/connexion';
import { MESSAGE_COMPTE_CREE, Verification } from '../verification/verification';
import { Inscription } from './inscription';

const URL_AUTH = `${environment.api.auth}/api/auth`;
const CALLBACK = 'https://samu360-d24d0.web.app/auth/callback';
const CALLBACK_ENCODE = encodeURIComponent(CALLBACK);
const CLE = 'proxymed.redirection-externe';
const EMAIL = 'patient@proxymed.fr';
const MOT_DE_PASSE = 'secret-inscription-123';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
const DEBUT = new Date('2026-12-16T10:00:00Z').getTime();

const ADRESSES_REFUSEES: [string, string][] = [
  ['autre chemin', 'https://samu360-d24d0.web.app/auth/callback/autre'],
  ['barre finale', 'https://samu360-d24d0.web.app/auth/callback/'],
  ['query ajoutee', 'https://samu360-d24d0.web.app/auth/callback?x=1'],
  ['http au lieu de https', 'http://samu360-d24d0.web.app/auth/callback'],
  ['sous-domaine voisin', 'https://evil.samu360-d24d0.web.app/auth/callback'],
  ['domaine voisin', 'https://samu360-d24d0.web.app.evil.com/auth/callback'],
  ['port different', 'https://samu360-d24d0.web.app:8443/auth/callback'],
  ['schema javascript:', 'javascript:alert(1)'],
  ['//evil.com', '//evil.com'],
  ['identifiants @evil.com', 'https://samu360-d24d0.web.app@evil.com/auth/callback'],
  ['vide', ''],
];

@Component({ template: '<p>accueil</p>' })
class AccueilFactice {}

/** Memes gardes que les vraies routes, composants charges directement. */
function gardes(chemin: string): Route['canActivate'] {
  return routes.find((r) => r.path === chemin)!.canActivate;
}

describe('Inscription : retour vers une application partenaire (redirect_uri)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let router: Router;
  let naviguerExterne: ReturnType<typeof vi.fn>;
  let consoleLog: ReturnType<typeof vi.spyOn>;

  /** Demarre (ou redemarre, comme un rechargement de l'onglet : sessionStorage est conserve). */
  async function demarrer(): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'connexion', canActivate: gardes('connexion'), component: Connexion },
          { path: 'inscription', canActivate: gardes('inscription'), component: Inscription },
          { path: 'verification', canActivate: gardes('verification'), component: Verification },
          { path: 'junior', component: AccueilFactice },
        ]),
        { provide: NAVIGATION_EXTERNE, useValue: naviguerExterne },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DEBUT);
    sessionStorage.clear();
    naviguerExterne = vi.fn();
    consoleLog = vi.spyOn(console, 'log');
    await demarrer();
  });

  afterEach(() => {
    http.verify();
    expect(consoleLog).not.toHaveBeenCalled();
    // Ni mot de passe ni badge dans l'adresse de notre site ni dans le stockage de redirection.
    expect(router.url).not.toContain(MOT_DE_PASSE);
    expect(router.url).not.toContain(JWT);
    for (let i = 0; i < sessionStorage.length; i++) {
      expect(sessionStorage.getItem(sessionStorage.key(i)!)).not.toContain(MOT_DE_PASSE);
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Chemin avec ?redirect_uri=<CALLBACK>, serialise comme le fait le routeur. */
  function avecRetour(chemin: string): string {
    const url = router.serializeUrl(
      router.createUrlTree([chemin], { queryParams: { redirect_uri: CALLBACK } }),
    );
    expect(router.parseUrl(url).queryParamMap.getAll('redirect_uri')).toEqual([CALLBACK]);
    return url;
  }

  function page(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function saisir(nom: string, valeur: string): void {
    const champ = page().querySelector<HTMLInputElement>(`input[formcontrolname="${nom}"]`)!;
    champ.value = valeur;
    champ.dispatchEvent(new Event('input'));
  }

  async function soumettre(): Promise<void> {
    page().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    harness.detectChanges();
  }

  async function stabiliser(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function lienBas(): string | null {
    return page().querySelector('.lien-bas a')!.getAttribute('href');
  }

  /** Formulaire /inscription rempli et accepte (202) : on arrive sur /verification. */
  async function sInscrire(): Promise<void> {
    saisir('nomComplet', 'Awa Diallo');
    saisir('email', EMAIL);
    saisir('motDePasse', MOT_DE_PASSE);
    saisir('confirmation', MOT_DE_PASSE);
    await soumettre();
    const requete = http.expectOne(`${URL_AUTH}/inscription`);
    expect(requete.request.body.motDePasse).toBe(MOT_DE_PASSE);
    requete.flush(
      { message: 'Code envoye', email: EMAIL, codeExpireLe: '', renvoiPossibleLe: '' },
      { status: 202, statusText: 'Accepted' },
    );
    await stabiliser();
    expect(router.url).toBe('/verification');
  }

  /** Code correct (201) : compte cree. */
  async function verifierCode(): Promise<void> {
    saisir('code', '123456');
    await soumettre();
    http.expectOne(`${URL_AUTH}/verification`).flush(
      {
        id: 'u-1',
        email: EMAIL,
        nomComplet: 'Awa Diallo',
        role: 'UTILISATEUR',
        actif: true,
        motDePasseTemporaire: false,
        dateCreation: '',
      },
      { status: 201, statusText: 'Created' },
    );
    await stabiliser();
  }

  describe('adresse autorisee', () => {
    it('conservee de /inscription a la fin de la verification, puis /connexion avec la meme adresse', async () => {
      await harness.navigateByUrl(`/inscription?redirect_uri=${CALLBACK_ENCODE}`);
      expect(sessionStorage.getItem(CLE)).toBe(CALLBACK);
      expect(lienBas()).toBe(avecRetour('/connexion'));

      await sInscrire();
      // L'adresse n'est pas dans l'URL de /verification, mais reste en sessionStorage.
      expect(sessionStorage.getItem(CLE)).toBe(CALLBACK);
      expect(lienBas()).toBe(avecRetour('/inscription'));

      await verifierCode();
      expect(router.url).toBe(avecRetour('/connexion'));
      expect(page().textContent).toContain(MESSAGE_COMPTE_CREE);
      // Pas de connexion automatique : aucun badge, aucune sortie vers SAMU.
      expect(sessionStorage.getItem('proxymed.session')).toBeNull();
      expect(naviguerExterne).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(CLE)).toBe(CALLBACK);
    });

    it('la connexion qui suit renvoie vers SAMU avec le badge dans le fragment', async () => {
      await harness.navigateByUrl(`/inscription?redirect_uri=${CALLBACK_ENCODE}`);
      await sInscrire();
      await verifierCode();

      // Le formulaire de connexion est vide : le mot de passe de l'inscription n'est pas repris.
      const champMotDePasse = page().querySelector<HTMLInputElement>(
        'input[formcontrolname="motDePasse"]',
      )!;
      expect(champMotDePasse.value).toBe('');

      saisir('email', EMAIL);
      saisir('motDePasse', MOT_DE_PASSE);
      await soumettre();
      http.expectOne(`${URL_AUTH}/connexion`).flush({
        accessToken: JWT,
        type: 'Bearer',
        expireDansSecondes: 3600,
        utilisateurId: 'u-1',
        email: EMAIL,
        role: 'UTILISATEUR',
        motDePasseTemporaire: false,
      });
      http.expectOne(`${URL_AUTH}/moi`).flush({
        id: 'u-1',
        email: EMAIL,
        nomComplet: 'Awa Diallo',
        role: 'UTILISATEUR',
        actif: true,
        motDePasseTemporaire: false,
        dateCreation: '',
      });

      expect(naviguerExterne).toHaveBeenCalledWith(
        `${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=3600`,
      );
      expect(sessionStorage.getItem(CLE)).toBeNull();
    });

    it('lien « Créer un compte » de /connexion : transmet l’adresse', async () => {
      await harness.navigateByUrl(`/connexion?redirect_uri=${CALLBACK_ENCODE}`);
      expect(lienBas()).toBe(avecRetour('/inscription'));
    });

    it('adresse modifiee dans le stockage pendant la verification : revalidee, ignoree', async () => {
      await harness.navigateByUrl(`/inscription?redirect_uri=${CALLBACK_ENCODE}`);
      await sInscrire();
      sessionStorage.setItem(CLE, 'https://evil.com/auth/callback');

      await verifierCode();
      expect(router.url).toBe('/connexion');
      expect(sessionStorage.getItem(CLE)).toBeNull();
    });
  });

  describe('rechargement de la page de verification', () => {
    it('retour a /inscription avec la meme adresse, puis parcours complet', async () => {
      await harness.navigateByUrl(`/inscription?redirect_uri=${CALLBACK_ENCODE}`);
      await sInscrire();

      await demarrer(); // rechargement : l'inscription en memoire est perdue
      await harness.navigateByUrl('/verification');
      await stabiliser();
      expect(router.url).toBe(avecRetour('/inscription'));
      expect(sessionStorage.getItem(CLE)).toBe(CALLBACK);

      await sInscrire();
      await verifierCode();
      expect(router.url).toBe(avecRetour('/connexion'));
    });

    it('adresse stockee qui ne figure pas dans la liste : /inscription sans parametre', async () => {
      sessionStorage.setItem(CLE, 'https://samu360-d24d0.web.app:8443/auth/callback');
      await harness.navigateByUrl('/verification');
      await stabiliser();
      expect(router.url).toBe('/inscription');
      expect(sessionStorage.getItem(CLE)).toBeNull();
    });

    it('sans adresse : comportement d’avant (/inscription)', async () => {
      await harness.navigateByUrl('/verification');
      await stabiliser();
      expect(router.url).toBe('/inscription');
    });
  });

  describe('adresse refusee : ignoree a chaque etape', () => {
    it.each(ADRESSES_REFUSEES)('%s', async (_cas, adresse) => {
      await harness.navigateByUrl(`/inscription?redirect_uri=${encodeURIComponent(adresse)}`);
      expect(sessionStorage.getItem(CLE)).toBeNull();
      expect(lienBas()).toBe('/connexion');
      // Aucun message qui revele la liste blanche.
      expect(page().querySelector('app-encadre')).toBeNull();

      await sInscrire();
      expect(lienBas()).toBe('/inscription');
      await verifierCode();
      expect(router.url).toBe('/connexion');
      expect(sessionStorage.getItem(CLE)).toBeNull();
    });

    it('parametre repete (meme autorise) : ignore', async () => {
      await harness.navigateByUrl(
        `/inscription?redirect_uri=${CALLBACK_ENCODE}&redirect_uri=${CALLBACK_ENCODE}`,
      );
      expect(sessionStorage.getItem(CLE)).toBeNull();
      expect(lienBas()).toBe('/connexion');
      await sInscrire();
      await verifierCode();
      expect(router.url).toBe('/connexion');
    });

    it('lien « Créer un compte » de /connexion avec une adresse refusee : sans parametre', async () => {
      await harness.navigateByUrl(`/connexion?redirect_uri=${encodeURIComponent('//evil.com')}`);
      expect(lienBas()).toBe('/inscription');
    });
  });

  describe('sans parametre : comportement identique a avant', () => {
    it('parcours complet vers /connexion, liens sans parametre', async () => {
      await harness.navigateByUrl('/inscription');
      expect(lienBas()).toBe('/connexion');
      await sInscrire();
      expect(lienBas()).toBe('/inscription');
      await verifierCode();
      expect(router.url).toBe('/connexion');
      expect(page().textContent).toContain(MESSAGE_COMPTE_CREE);
      expect(naviguerExterne).not.toHaveBeenCalled();
    });

    it("une ancienne demande restee en stockage n'est pas utilisee", async () => {
      sessionStorage.setItem(CLE, CALLBACK);
      await harness.navigateByUrl('/inscription');
      expect(sessionStorage.getItem(CLE)).toBeNull();
      await sInscrire();
      await verifierCode();
      expect(router.url).toBe('/connexion');
    });

    it('lien « Créer un compte » de /connexion : sans parametre', async () => {
      await harness.navigateByUrl('/connexion');
      expect(lienBas()).toBe('/inscription');
    });
  });

  describe('utilisateur deja connecte', () => {
    async function sessionExistante(): Promise<void> {
      sessionStorage.setItem(
        'proxymed.session',
        JSON.stringify({
          badge: JWT,
          role: 'MEDECIN_JUNIOR',
          email: 'medecin@proxymed.fr',
          expireLe: DEBUT + 1800 * 1000,
          motDePasseTemporaire: false,
        }),
      );
      await demarrer();
    }

    it('la vraie route /inscription utilise la garde de redirection avant inviteGuard', () => {
      expect(gardes('inscription')).toEqual([redirectionExterneGuard, inviteGuard]);
    });

    it('adresse autorisee : renvoi immediat avec le badge dans le fragment', async () => {
      await sessionExistante();
      await harness.navigateByUrl(`/inscription?redirect_uri=${CALLBACK_ENCODE}`);

      expect(naviguerExterne).toHaveBeenCalledTimes(1);
      expect(naviguerExterne).toHaveBeenCalledWith(
        `${CALLBACK}#access_token=${JWT}&token_type=Bearer&expires_in=1800`,
      );
      expect(router.url).not.toContain('junior');
      expect(sessionStorage.getItem(CLE)).toBeNull();
    });

    it.each(ADRESSES_REFUSEES)(
      'adresse refusee (%s) : renvoi vers l’accueil',
      async (_c, adresse) => {
        await sessionExistante();
        await harness.navigateByUrl(`/inscription?redirect_uri=${encodeURIComponent(adresse)}`);
        expect(naviguerExterne).not.toHaveBeenCalled();
        expect(router.url).toBe('/junior');
      },
    );

    it('sans parametre : renvoi vers l’accueil, comme avant', async () => {
      await sessionExistante();
      await harness.navigateByUrl('/inscription');
      expect(naviguerExterne).not.toHaveBeenCalled();
      expect(router.url).toBe('/junior');
    });
  });
});
