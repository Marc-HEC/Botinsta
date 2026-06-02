/**
 * Memoire du bot (court terme + long terme), persistee dans logs/memory.json.
 *
 * - Memoire LONGUE (persistee) :
 *     - utilisateurs deja suivis / likes / contactes (evite les doublons),
 *     - historique horodate des actions.
 * - Memoire COURTE (en RAM, le temps du run) :
 *     - derniere serie d'actions de la session courante.
 *
 * Sert de base a un comportement "reflechi" : avant d'agir, le bot peut
 * consulter cette memoire pour ne pas reliker / refollow / spammer.
 */
import * as fs from 'fs';
import * as path from 'path';
import logger from '../utils/logger';

const MEMORY_FILE = path.resolve(process.cwd(), 'logs', 'memory.json');

export interface ActionRecord {
  type: 'like' | 'follow' | 'comment' | 'dm' | 'story';
  target: string; // username ou URL du post
  at: string; // ISO timestamp
  note?: string;
}

/** Snapshot d'un profil scrape (memoire "deep"). */
export interface ProfileSnapshot {
  username: string;
  bio?: string;
  followers?: number;
  following?: number;
  postsCount?: number;
  isPrivate?: boolean;
  isVerified?: boolean;
  scrapedAt: string;
}

/** Etat d'une conversation DM multi-etapes. */
export interface ConversationState {
  username: string;
  script: string;
  step: number; // prochaine etape a envoyer
  lastBotMessageAt: string;
}

interface LongTermMemory {
  followed: string[];
  liked: string[];
  commented: string[];
  dmed: string[];
  history: ActionRecord[];
  /** Profils scrapes, indexes par username. */
  profiles: Record<string, ProfileSnapshot>;
  /** Conversations DM en cours, indexees par username. */
  conversations: Record<string, ConversationState>;
}

function emptyMemory(): LongTermMemory {
  return {
    followed: [],
    liked: [],
    commented: [],
    dmed: [],
    history: [],
    profiles: {},
    conversations: {},
  };
}

class MemoryStore {
  private long: LongTermMemory;
  /** Memoire courte : actions de la session courante uniquement. */
  public shortTerm: ActionRecord[] = [];

  constructor() {
    this.long = this.load();
  }

  private load(): LongTermMemory {
    try {
      if (fs.existsSync(MEMORY_FILE)) {
        const raw = fs.readFileSync(MEMORY_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<LongTermMemory>;
        return { ...emptyMemory(), ...parsed };
      }
    } catch (err) {
      logger.warn(`Lecture memory.json impossible, reinitialisation. ${String(err)}`);
    }
    return emptyMemory();
  }

  private persist(): void {
    try {
      fs.writeFileSync(MEMORY_FILE, JSON.stringify(this.long, null, 2), 'utf-8');
    } catch (err) {
      logger.error(`Ecriture memory.json impossible : ${String(err)}`);
    }
  }

  /** Verifie si une cible a deja recu une action de ce type. */
  hasDone(type: ActionRecord['type'], target: string): boolean {
    switch (type) {
      case 'follow':
        return this.long.followed.includes(target);
      case 'like':
        return this.long.liked.includes(target);
      case 'comment':
        return this.long.commented.includes(target);
      case 'dm':
        return this.long.dmed.includes(target);
      default:
        return false;
    }
  }

  /** Enregistre une action effectuee (memoire courte + longue + historique). */
  remember(record: Omit<ActionRecord, 'at'>): void {
    const full: ActionRecord = { ...record, at: new Date().toISOString() };
    this.shortTerm.push(full);
    this.long.history.push(full);

    switch (record.type) {
      case 'follow':
        if (!this.long.followed.includes(record.target)) this.long.followed.push(record.target);
        break;
      case 'like':
        if (!this.long.liked.includes(record.target)) this.long.liked.push(record.target);
        break;
      case 'comment':
        if (!this.long.commented.includes(record.target)) this.long.commented.push(record.target);
        break;
      case 'dm':
        if (!this.long.dmed.includes(record.target)) this.long.dmed.push(record.target);
        break;
    }
    // Limite l'historique a 1000 entrees pour eviter un fichier qui gonfle.
    if (this.long.history.length > 1000) {
      this.long.history = this.long.history.slice(-1000);
    }
    this.persist();
  }

  /** Retourne les N dernieres actions enregistrees (memoire longue). */
  recent(n = 10): ActionRecord[] {
    return this.long.history.slice(-n);
  }

  /** Enregistre / met a jour le snapshot d'un profil scrape. */
  rememberProfile(profile: ProfileSnapshot): void {
    this.long.profiles[profile.username] = profile;
    this.persist();
  }

  /** Recupere le dernier snapshot connu d'un profil. */
  getProfile(username: string): ProfileSnapshot | undefined {
    return this.long.profiles[username];
  }

  /** Recupere l'etat de conversation d'un utilisateur (ou undefined). */
  getConversation(username: string): ConversationState | undefined {
    return this.long.conversations[username];
  }

  /** Cree / met a jour l'etat d'une conversation DM. */
  setConversation(state: ConversationState): void {
    this.long.conversations[state.username] = state;
    this.persist();
  }

  /** Liste toutes les conversations en cours. */
  allConversations(): ConversationState[] {
    return Object.values(this.long.conversations);
  }

  /** Stats rapides pour le logging. */
  stats(): string {
    return (
      `[Memoire] followed=${this.long.followed.length} liked=${this.long.liked.length} ` +
      `commented=${this.long.commented.length} dmed=${this.long.dmed.length} ` +
      `history=${this.long.history.length} sessionActions=${this.shortTerm.length}`
    );
  }
}

export const memory = new MemoryStore();
export default memory;
