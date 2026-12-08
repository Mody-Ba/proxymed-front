/**
 * Adresses de production des services PROXYMED.
 * Remplace environment.ts lors d'un build "production" (voir angular.json, fileReplacements).
 */
export const environment = {
  production: true,
  api: {
    auth: 'https://samu360-auth-6c8567036114.herokuapp.com',
    fiche1: 'https://samu360-visits-cc9fb9b3ddda.herokuapp.com',
    // Fiche 2 fusionnee dans le serveur de la Fiche 1 : meme adresse.
    fiche2: 'https://samu360-visits-cc9fb9b3ddda.herokuapp.com',
  },
};
