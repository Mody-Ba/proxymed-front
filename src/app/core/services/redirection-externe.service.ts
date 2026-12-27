import { inject, Injectable, InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

/**
 * Garde l'adresse de retour pendant la connexion (et le changement de mot de passe temporaire),
 * ainsi que pendant l'inscription -> verification du code (survit au rechargement de l'onglet).
 */
const CLE_REDIRECTION = 'proxymed.redirection-externe';

/** Quitte l'application vers une adresse externe. Remplacable dans les tests. */
export const NAVIGATION_EXTERNE = new InjectionToken<(url: string) => void>('NAVIGATION_EXTERNE', {
  providedIn: 'root',
  factory: () => (url: string) => window.location.replace(url),
});

/** Comparaison EXACTE de la chaine complete avec la liste blanche de l'environnement. */
export function redirectionAutorisee(adresse: unknown): adresse is string {
  return typeof adresse === 'string' && environment.redirectionsAutorisees.includes(adresse);
}

/**
 * Renvoi vers une application partenaire (SAMU) apres connexion, avec le badge dans le
 * fragment de l'adresse : <redirect_uri>#access_token=...&token_type=Bearer&expires_in=...
 * Le fragment n'est jamais envoye au serveur par le navigateur.
 */
@Injectable({ providedIn: 'root' })
export class RedirectionExterneService {
  private readonly auth = inject(AuthService);
  private readonly naviguer = inject(NAVIGATION_EXTERNE);

  /**
   * Appele a l'ouverture de /connexion et /inscription avec les valeurs de ?redirect_uri=.
   * Seule une valeur unique et autorisee est gardee ; sinon toute demande precedente est oubliee.
   */
  memoriser(valeurs: readonly string[]): void {
    this.oublier();
    if (valeurs.length === 1 && redirectionAutorisee(valeurs[0])) {
      try {
        sessionStorage.setItem(CLE_REDIRECTION, valeurs[0]);
      } catch {
        // Stockage indisponible : pas de redirection, comportement normal.
      }
    }
  }

  /**
   * Si une adresse autorisee est en attente et que la session est utilisable (mot de passe
   * definitif), quitte l'application vers elle. Renvoie true si la redirection est lancee.
   */
  redirigerSiDemandee(): boolean {
    const adresse = this.lire();
    if (!redirectionAutorisee(adresse)) {
      this.oublier();
      return false;
    }
    if (this.auth.motDePasseTemporaire()) {
      // Garde l'adresse : la redirection se fera apres le changement de mot de passe.
      return false;
    }
    const jeton = this.auth.jetonPourRedirection();
    if (!jeton) {
      return false;
    }
    this.oublier();
    const fragment = new URLSearchParams({
      access_token: jeton.jeton,
      token_type: 'Bearer',
      expires_in: String(jeton.expireDansSecondes),
    }).toString();
    this.naviguer(`${adresse}#${fragment}`);
    return true;
  }

  /**
   * Adresse en attente, revalidee contre la liste blanche a chaque lecture ; une valeur
   * stockee qui n'y figure pas (ou plus) est oubliee. Sert au parcours inscription -> verification.
   */
  adresseEnAttente(): string | null {
    const adresse = this.lire();
    if (redirectionAutorisee(adresse)) {
      return adresse;
    }
    this.oublier();
    return null;
  }

  /** Parametres a ajouter aux liens internes (connexion <-> inscription) : vide sans adresse valide. */
  parametresRetour(): Record<string, string> {
    const adresse = this.adresseEnAttente();
    return adresse ? { redirect_uri: adresse } : {};
  }

  /** Chemin interne qui transmet l'adresse en attente ; le chemin seul sans adresse valide. */
  cheminAvecRetour(chemin: string): string {
    const adresse = this.adresseEnAttente();
    return adresse ? `${chemin}?redirect_uri=${encodeURIComponent(adresse)}` : chemin;
  }

  private lire(): string | null {
    try {
      return sessionStorage.getItem(CLE_REDIRECTION);
    } catch {
      return null;
    }
  }

  private oublier(): void {
    try {
      sessionStorage.removeItem(CLE_REDIRECTION);
    } catch {
      // Stockage indisponible : rien a effacer.
    }
  }
}
