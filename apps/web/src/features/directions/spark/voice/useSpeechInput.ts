import { useCallback, useEffect, useRef, useState } from "react";
import { useSessionStore } from "@/stores/session";
import { SPARK_DICTATE_ID, SPARK_INPUT_ID } from "../sparkIds";
import { DictationSession, type DictationPlace } from "./DictationSession";
import {
  forgetChoice,
  hasDictatedHere,
  keepChoice,
  readChoice,
} from "./dictationChoice";
import { installDevicePack, microphonePermission } from "./dictationDevice";
import {
  DEFAULT_LANGUAGE,
  languageTag,
  type DictationLanguageId,
} from "./dictationLanguage";
import {
  appendHeard,
  problemOf,
  speechConstructor,
  type DictationProblem,
} from "./speech";
import { useDeviceReadiness } from "./useDeviceReadiness";

export type DictationPhase =
  | "off"
  | "idle"
  | "choosing"
  | "preparing"
  | "waiting"
  | "listening"
  | "stopping";
export type Offer = "device" | "service" | "later";

export interface Dictation {
  phase: DictationPhase;
  where: DictationPlace | null;
  offers: Offer[];
  problem: DictationProblem | null;
  /** Listening ended with words in the field. */
  done: boolean;
  /** A session or the notice is open: Escape belongs to dictation, not to the panel. */
  active: boolean;
  /** The microphone's switch is on: setting up, waiting, listening or stopping. */
  pressed: boolean;
  press: () => void;
  choose: (offer: Offer) => void;
  dismiss: () => void;
  stop: () => void;
  /** Aborts and drops late words: sending, a new conversation, closing. */
  cancel: () => void;
  /** The field changed: any text this hook did not write is the person's own edit, and wins. */
  noteEdit: (text: string) => void;
}

interface Options {
  draft: string;
  setDraft: (text: string) => void;
  /** The last answer of the server's rule, for whether the button is worth showing. */
  browserService: boolean;
  /** Asks the rule again, at the press. */
  recheckService: () => Promise<boolean>;
  maxLength: number;
  /** The language listened for. It is locked while anything but idle, so it never changes under a session. */
  language: DictationLanguageId;
  /**
   * The panel is open. For a person who has dictated in this browser before, the browser is asked
   * about the language then, not at the press. For a first-time person the press asks: the call
   * crashes the page in some browsers (the Chromium headless shell), so it is not made for everyone.
   */
  open: boolean;
}

const RUNNING: DictationPhase[] = ["waiting", "listening", "stopping"];

/**
 * Dictation for one text field. A press checks the microphone's permission
 * and starts on the computer if the browser can (it was asked when the panel
 * opened); otherwise it asks the server's rule again and shows the notice
 * (once, then the choice is kept for this person) before the browser's own
 * speech service is used. Every start on the service follows a rule check
 * made in the same action. Nothing starts in
 * an effect, so a double mount does nothing, and nothing is ever sent: the
 * words go into the field, and only the person sends them.
 */
export function useSpeechInput(options: Options): Dictation {
  const {
    draft,
    setDraft,
    browserService,
    recheckService,
    maxLength,
    language,
    open,
  } = options;
  const tag = languageTag(language);
  const person = useSessionStore((state) => state.session?.user.id);
  // Read at each render: the first kept choice turns the open-time check on from the next one.
  const readiness = useDeviceReadiness(open, language, hasDictatedHere(person));
  const [phase, setPhaseState] = useState<DictationPhase>("idle");
  const [where, setWhere] = useState<DictationPlace | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [problem, setProblem] = useState<DictationProblem | null>(null);
  const [done, setDone] = useState(false);
  const [gone, setGone] = useState(false);
  const phaseRef = useRef<DictationPhase>("idle");
  const session = useRef<DictationSession | null>(null);
  const run = useRef(0);
  const base = useRef("");
  const written = useRef(new Set<string>());
  const heard = useRef(false);
  const deviceTried = useRef(false);
  const serviceOk = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const go = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const toField = () => {
    if (document.activeElement?.id === SPARK_DICTATE_ID) {
      document.getElementById(SPARK_INPUT_ID)?.focus();
    }
  };
  const giveUp = (why: DictationProblem) => {
    setProblem(why);
    // Only English ends dictation for good: in another language the person can still pick English.
    if (language === DEFAULT_LANGUAGE) setGone(true);
    go("idle");
    document.getElementById(SPARK_INPUT_ID)?.focus();
  };

  const cancel = useCallback(() => {
    run.current += 1;
    session.current?.abort();
    session.current = null;
    setOffers([]);
    setProblem(null);
    setDone(false);
    setWhere(null);
    go("idle");
  }, [go]);

  const deviceFailed = () => {
    // One try a session: the next press does not offer the set-up again.
    deviceTried.current = true;
    forgetChoice(person, language);
    readiness.drop(language);
    if (!serviceOk.current) {
      giveUp("deviceSetupEnd");
      return;
    }
    setProblem("deviceSetup");
    setOffers(["service", "later"]);
    go("choosing");
  };

  const begin = (place: DictationPlace, mine: number) => {
    const recogniser = speechConstructor();
    if (recogniser === null || mine !== run.current) return;
    base.current = draftRef.current;
    heard.current = false;
    written.current.clear();
    setOffers([]);
    setWhere(place);
    go("waiting");
    const next: DictationSession = new DictationSession(
      recogniser,
      place,
      tag,
      {
        onListening: () => {
          go("listening");
        },
        onHeard: (words) => {
          if (words === "") return;
          heard.current = true;
          const { text, cut } = appendHeard(base.current, words, maxLength);
          written.current.add(text);
          setDraft(text);
          toField();
          if (cut) {
            setProblem("textLimit");
            next.stop();
          }
        },
        onProblem: (code) => {
          const why = code === "time-limit" ? "timeLimit" : problemOf(code);
          // Words already in the field are the answer: a quiet end is not an error.
          if (why === null || (why === "noSpeech" && heard.current)) return;
          // Whatever went wrong, what was known about this language may no longer be so.
          readiness.drop(language);
          if (why === "unsupported" || why === "languageUnsupported") {
            if (place === "device") {
              deviceFailed();
              return;
            }
            giveUp(why);
            return;
          }
          setProblem((before) => before ?? why);
        },
        onEnd: () => {
          session.current = null;
          setDone(heard.current);
          setWhere(null);
          go("idle");
        },
      },
    );
    session.current = next;
    if (next.start() === "failed") {
      session.current = null;
      if (place === "device") deviceFailed();
      else giveUp("unexpected");
    }
  };

  const setUp = async (mine: number) => {
    const recogniser = speechConstructor();
    if (recogniser === null) return;
    setOffers([]);
    setWhere("device");
    go("preparing");
    const ready = await installDevicePack(recogniser, tag);
    if (mine !== run.current) return;
    if (!ready) {
      deviceFailed();
      return;
    }
    readiness.remember(language, "available");
    keepChoice(person, "device", language);
    begin("device", mine);
  };

  const press = () => {
    const now = phaseRef.current;
    if (now === "stopping") return;
    if (now === "waiting" || now === "listening") {
      session.current?.stop();
      go("stopping");
      return;
    }
    if (now === "preparing" || now === "choosing") {
      cancel();
      return;
    }
    const recogniser = speechConstructor();
    if (recogniser === null) return;
    const mine = ++run.current;
    setProblem(null);
    setDone(false);
    void (async () => {
      // A blocked microphone is said at once: the notice would only lead to it.
      if ((await microphonePermission()) === "denied") {
        if (mine === run.current) setProblem("blocked");
        return;
      }
      // Asked when the panel opened, so on the common path this is already answered.
      const device = deviceTried.current
        ? "unavailable"
        : await readiness.check(language);
      if (mine !== run.current) return;
      if (device === "available") {
        begin("device", mine);
        return;
      }
      // The server's rule is used only from here on, and a yes from before is never acted on.
      serviceOk.current = await recheckService();
      if (mine !== run.current) return;
      const canSetUp = device === "downloadable" || device === "downloading";
      const kept = readChoice(person, language);
      if (kept === "service" && serviceOk.current) {
        begin("service", mine);
        return;
      }
      if (kept === "device" && canSetUp) {
        void setUp(mine);
        return;
      }
      const list: Offer[] = [
        ...(canSetUp ? (["device"] as const) : []),
        ...(serviceOk.current ? (["service"] as const) : []),
      ];
      if (list.length === 0) {
        giveUp(
          deviceTried.current
            ? "deviceSetupEnd"
            : language === DEFAULT_LANGUAGE
              ? "unsupported"
              : "languageUnsupported",
        );
        return;
      }
      setOffers([...list, "later"]);
      go("choosing");
    })();
  };

  const choose = (offer: Offer) => {
    if (offer === "later") {
      cancel();
      return;
    }
    const mine = ++run.current;
    setProblem(null);
    if (offer === "service") {
      // The notice may have stood open while the rule changed: a stale yes is never acted on.
      void (async () => {
        serviceOk.current = await recheckService();
        if (mine !== run.current) return;
        if (!serviceOk.current) {
          setOffers([]);
          giveUp(
            language === DEFAULT_LANGUAGE
              ? "unsupported"
              : "languageUnsupported",
          );
          return;
        }
        keepChoice(person, "service", language);
        begin("service", mine);
      })();
      return;
    }
    void setUp(mine);
  };

  const stop = () => {
    if (phaseRef.current === "choosing" || phaseRef.current === "preparing") {
      cancel();
      return;
    }
    if (!RUNNING.includes(phaseRef.current)) return;
    session.current?.stop();
    go("stopping");
  };

  const noteEdit = (text: string) => {
    const running =
      session.current !== null || phaseRef.current === "preparing";
    if (running && !written.current.has(text)) cancel();
    // The words on screen are no longer the ones dictation wrote.
    else if (!running && !written.current.has(text)) setDone(false);
  };

  // A pack is one language's: what was tried or refused for another does not carry over.
  useEffect(() => {
    // A press still awaiting its checks holds the old language: it must not start a session for it.
    run.current += 1;
    deviceTried.current = false;
    serviceOk.current = false;
    setGone(false);
    setProblem(null);
    setDone(false);
  }, [language]);

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) session.current?.stop();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      run.current += 1;
      session.current?.abort();
      session.current = null;
    };
  }, []);

  const recogniser = speechConstructor();
  // Absent in some environments, and only a plain false is a refusal.
  const secure: unknown = Reflect.get(window, "isSecureContext");
  const unusable =
    recogniser === null ||
    secure === false ||
    gone ||
    (recogniser.available === undefined && !browserService);
  const shown: DictationPhase = phase === "idle" && unusable ? "off" : phase;
  return {
    phase: shown,
    where,
    offers,
    problem,
    done,
    // Stopping is not active: a second Escape then closes the panel, as it would with no dictation.
    active: ["choosing", "preparing", "waiting", "listening"].includes(shown),
    pressed: shown === "preparing" || RUNNING.includes(shown),
    press,
    choose,
    dismiss: () => {
      if (phaseRef.current === "choosing") cancel();
    },
    stop,
    cancel,
    noteEdit,
  };
}
