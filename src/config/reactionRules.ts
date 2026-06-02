/**
 * Regles de reaction "communautaires" (100% local, sans API externe).
 *
 * Le bot lit la legende d'un post et choisit une action selon ces regles :
 * - keywords : mots-cles recherches dans la legende (insensible a la casse),
 * - action   : ce qu'il fait si un mot-cle matche,
 * - commentTemplates : messages possibles (un est choisi aleatoirement),
 * - probability : chance d'agir (0-1) pour un comportement non robotique.
 *
 * Personnalise librement ces regles selon ta communaute / thematique.
 * La PREMIERE regle qui matche est appliquee ; sinon la regle par defaut.
 */

export type ReactionAction = 'like' | 'comment' | 'like+comment' | 'skip';

export interface ReactionRule {
  keywords: string[];
  action: ReactionAction;
  commentTemplates: string[];
  probability: number;
}

export const defaultRules: ReactionRule[] = [
  // Contenu a eviter (promo / spam) -> on ne fait rien.
  {
    keywords: ['promo', 'vente', 'soldes', 'giveaway', 'concours', 'lien en bio', 'link in bio'],
    action: 'skip',
    commentTemplates: [],
    probability: 1,
  },
  // Photos / paysages -> like + commentaire valorisant.
  {
    keywords: ['photo', 'sunset', 'coucher', 'paysage', 'nature', 'voyage', 'travel'],
    action: 'like+comment',
    commentTemplates: ['Magnifique !', 'Superbe cliche !', 'Wow, splendide !', 'Trop beau !'],
    probability: 0.6,
  },
  // Sport / fitness -> like + encouragement.
  {
    keywords: ['sport', 'fitness', 'workout', 'muscu', 'training', 'course', 'running'],
    action: 'like+comment',
    commentTemplates: ['Force a toi !', 'Belle motivation !', 'Continue comme ca !'],
    probability: 0.5,
  },
  // Cuisine / food -> like simple.
  {
    keywords: ['food', 'cuisine', 'recette', 'plat', 'gateau', 'dessert'],
    action: 'like',
    commentTemplates: [],
    probability: 0.7,
  },
];

/** Regle appliquee si aucune regle ci-dessus ne matche. */
export const fallbackRule: ReactionRule = {
  keywords: [],
  action: 'like',
  commentTemplates: [],
  probability: 0.3,
};
