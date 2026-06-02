/**
 * Scripts de conversation pour les DM multi-etapes.
 *
 * Chaque script est une suite de messages. Le bot envoie l'etape 0 en premier,
 * puis (lors des passages suivants) avance d'une etape si l'utilisateur a repondu.
 *
 * Placeholders supportes : {username}, {topic}
 * Personnalise ces scripts selon ton usage (reste non-spammy et pertinent).
 */
export interface DmScript {
  /** Messages successifs (etape 0 = message initial). */
  steps: string[];
  /** Variables de remplacement par defaut. */
  vars?: Record<string, string>;
}

export const dmScripts: Record<string, DmScript> = {
  welcome: {
    steps: [
      'Salut {username} ! J\u2019aime beaucoup ton contenu 🙌',
      'Merci d\u2019avoir repondu ! Tu publies surtout autour de {topic} ?',
      'Top, je vais suivre ca de pres. Bonne continuation !',
    ],
    vars: { topic: 'ta thematique' },
  },
  networking: {
    steps: [
      'Hello {username}, on partage pas mal d\u2019interets en commun, ravi de te croiser ici !',
      'Avec plaisir d\u2019echanger sur {topic} quand tu veux.',
    ],
    vars: { topic: 'nos sujets communs' },
  },
};

/** Remplace les placeholders {key} dans un message. */
export function renderMessage(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? `{${key}}`);
}
