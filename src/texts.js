// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget: connection status,
// reports and errors of the actions. Four languages; German says "du",
// Spanish "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

/**
 * A failed action: Gladys shows the multi-language message in red (what a
 * handler returns is shown in green, as a success).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the IP address of your IAMMETER meter in the configuration.',
    fr: "Saisissez l'adresse IP de votre compteur IAMMETER dans la configuration.",
    de: 'Gib die IP-Adresse deines IAMMETER-Zählers in der Konfiguration ein.',
    es: 'Introduzca la dirección IP de su medidor IAMMETER en la configuración.',
  },
  badCredentials: {
    en: 'The IAMMETER meter refuses the user name or password: enter those of its web page.',
    fr: "Le compteur IAMMETER refuse l'identifiant ou le mot de passe : saisissez ceux de sa page web.",
    de: 'Der IAMMETER-Zähler lehnt Benutzername oder Passwort ab: Gib die Zugangsdaten seiner Weboberfläche ein.',
    es: 'El medidor IAMMETER rechaza el usuario o la contraseña: introduzca los de su página web.',
  },
  noAnswer: {
    en: 'No IAMMETER meter answers: check its IP address and that it is on the same network as Gladys.',
    fr: "Aucun compteur IAMMETER ne répond : vérifiez son adresse IP et qu'il est sur le même réseau que Gladys.",
    de: 'Kein IAMMETER-Zähler antwortet: Prüfe seine IP-Adresse und ob er im selben Netzwerk wie Gladys ist.',
    es: 'Ningún medidor IAMMETER responde: compruebe su dirección IP y que está en la misma red que Gladys.',
  },
};

export const ACTION_TEXT = {
  noHost: CONNECTION_TEXT.noHost,
  unknownMeter: {
    en: 'Unknown IAMMETER meter: choose one added in Gladys.',
    fr: 'Compteur IAMMETER inconnu : choisissez-en un ajouté dans Gladys.',
    de: 'Unbekannter IAMMETER-Zähler: Wähle einen, der in Gladys hinzugefügt ist.',
    es: 'Medidor IAMMETER desconocido: elija uno añadido en Gladys.',
  },
  meterUnreachable: {
    en: 'The IAMMETER meter does not answer.',
    fr: 'Le compteur IAMMETER ne répond pas.',
    de: 'Der IAMMETER-Zähler antwortet nicht.',
    es: 'El medidor IAMMETER no responde.',
  },
};

// Pieces of the "Test the meters" report, one table per language.
export const TEST_TEXT = {
  en: {
    ok: 'read',
    unreachable: 'no answer',
    auth: 'user name or password refused',
    http: 'unexpected answer',
    format: 'not an IAMMETER meter',
    ignored: (list) => `Ignored addresses: ${list}.`,
  },
  fr: {
    ok: 'lu',
    unreachable: 'pas de réponse',
    auth: 'identifiant ou mot de passe refusé',
    http: 'réponse inattendue',
    format: "n'est pas un compteur IAMMETER",
    ignored: (list) => `Adresses ignorées : ${list}.`,
  },
  de: {
    ok: 'gelesen',
    unreachable: 'keine Antwort',
    auth: 'Benutzername oder Passwort abgelehnt',
    http: 'unerwartete Antwort',
    format: 'kein IAMMETER-Zähler',
    ignored: (list) => `Ignorierte Adressen: ${list}.`,
  },
  es: {
    ok: 'leído',
    unreachable: 'sin respuesta',
    auth: 'usuario o contraseña rechazados',
    http: 'respuesta inesperada',
    format: 'no es un medidor IAMMETER',
    ignored: (list) => `Direcciones ignoradas: ${list}.`,
  },
};

const formatWatts = (watts, language) =>
  `${Math.round(watts).toLocaleString(language === 'en' ? 'en-US' : language)} W`;

/**
 * Report of the "Test the meters" action, in the four languages.
 * @param {{ results: { host: string, ok: boolean, code?: string, name?: string, power?: number }[], invalidHosts: string[] }} summary
 */
export function testMessage({ results, invalidHosts = [] }) {
  const message = {};
  for (const [language, text] of Object.entries(TEST_TEXT)) {
    const lines = results.map((result) =>
      result.ok
        ? `${result.name} (${result.host}): ${text.ok}, ${formatWatts(result.power ?? 0, language)}`
        : `${result.host}: ${text[result.code] ?? text.unreachable}`,
    );
    if (invalidHosts.length > 0) {
      lines.push(text.ignored(invalidHosts.join(', ')));
    }
    message[language] = lines.join(' · ').slice(0, 500);
  }
  return message;
}
