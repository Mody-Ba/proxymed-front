import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { Role } from '../models/role.model';
import { AuthService } from '../services/auth.service';
import { InscriptionService } from '../services/inscription.service';
import { RedirectionExterneService } from '../services/redirection-externe.service';

/*
 * Ces gardes servent seulement a l'affichage (ne pas montrer une page inutile).
 * Elles ne protegent aucune donnee : chaque appel est verifie par le serveur, qui
 * repond 401 ou 403 quel que soit l'etat du front.
 */

function verifierAcces(rolesAutorises?: readonly Role[]): true | UrlTree {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.estConnecte()) {
    return router.parseUrl('/connexion');
  }
  if (auth.motDePasseTemporaire()) {
    return router.parseUrl('/changer-mot-de-passe');
  }
  const role = auth.role();
  if (rolesAutorises && (!role || !rolesAutorises.includes(role))) {
    return router.parseUrl('/acces-refuse');
  }
  return true;
}

/** Connecte, avec un mot de passe definitif. */
export const authGuard: CanActivateFn = () => verifierAcces();

/** Connecte, mot de passe definitif et role parmi ceux indiques. */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return () => verifierAcces(roles);
}

/** Connecte, meme avec un mot de passe temporaire (page /changer-mot-de-passe). */
export const connecteGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.estConnecte() ? true : inject(Router).parseUrl('/connexion');
};

/** Pages publiques (connexion, inscription) : un compte deja connecte est renvoye vers son accueil. */
export const inviteGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.estConnecte() ? inject(Router).parseUrl(auth.urlAccueil()) : true;
};

/**
 * Pages /connexion et /inscription, avant inviteGuard : un compte deja connecte qui arrive avec un
 * ?redirect_uri= de la liste blanche est renvoye tout de suite vers l'application partenaire
 * (badge dans le fragment). Sinon la navigation continue comme avant.
 * Avec un mot de passe temporaire, l'adresse est gardee et inviteGuard envoie vers
 * /changer-mot-de-passe : la redirection se fera apres le changement.
 */
export const redirectionExterneGuard: CanActivateFn = (route) => {
  if (!inject(AuthService).estConnecte()) {
    return true; // La page de connexion lit elle-meme le parametre.
  }
  const redirection = inject(RedirectionExterneService);
  redirection.memoriser(route.queryParamMap.getAll('redirect_uri'));
  return redirection.redirigerSiDemandee() ? false : true;
};

/**
 * Page /verification : sans inscription en cours (rechargement, acces direct), retour a
 * /inscription, avec l'adresse de retour en attente si elle est toujours autorisee.
 */
export const inscriptionEnCoursGuard: CanActivateFn = () =>
  inject(InscriptionService).enCours()
    ? true
    : inject(Router).parseUrl(inject(RedirectionExterneService).cheminAvecRetour('/inscription'));
