export const DEFAULT_TIME_ZONE = 'Europe/Madrid';

export const LOCALES = {
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
};

export const MESSAGES = {
  activityPendingApproval: {
    en: {
      title: 'New activity pending approval',
      body: '"{title}" needs your review.',
    },
    es: {
      title: 'Nueva actividad pendiente de aprobación',
      body: '«{title}» necesita tu revisión.',
    },
    fr: {
      title: "Nouvelle activité en attente d'approbation",
      body: '« {title} » nécessite votre validation.',
    },
    de: {
      title: 'Neue Aufgabe wartet auf Genehmigung',
      body: '„{title}“ muss überprüft werden.',
    },
  },

  activityScheduled: {
    en: {
      title: 'Activity scheduled for you',
      body: '"{title}" starts at {when}.',
    },
    es: {
      title: 'Actividad programada para ti',
      body: '«{title}» empieza el {when}.',
    },
    fr: {
      title: 'Activité planifiée pour vous',
      body: '« {title} » commence le {when}.',
    },
    de: {
      title: 'Aufgabe für dich geplant',
      body: '„{title}“ beginnt am {when}.',
    },
  },

  activityNeedsValidation: {
    en: {
      title: 'Activity needs validation',
      body: '"{title}" was added in the past and needs your approval.',
    },
    es: {
      title: 'Actividad pendiente de validación',
      body: '«{title}» se añadió en el pasado y necesita tu aprobación.',
    },
    fr: {
      title: 'Activité à valider',
      body: '« {title} » a été ajoutée dans le passé et attend votre approbation.',
    },
    de: {
      title: 'Aufgabe muss bestätigt werden',
      body: '„{title}“ wurde nachträglich eingetragen und braucht deine Bestätigung.',
    },
  },

  activityCompleted: {
    en: {
      title: 'Activity completed',
      body: '"{title}" has just been completed.',
    },
    es: {
      title: 'Actividad completada',
      body: '«{title}» acaba de completarse.',
    },
    fr: {
      title: 'Activité terminée',
      body: "« {title} » vient d'être terminée.",
    },
    de: {
      title: 'Aufgabe erledigt',
      body: '„{title}“ wurde gerade erledigt.',
    },
  },

  activityValidated: {
    en: {
      title: 'Activity validated!',
      body: 'Your activity was approved. You earned {coins} coins.',
    },
    es: {
      title: '¡Actividad validada!',
      body: 'Tu actividad fue aprobada. Has ganado {coins} monedas.',
    },
    fr: {
      title: 'Activité validée !',
      body: 'Votre activité a été approuvée. Vous avez gagné {coins} pièces.',
    },
    de: {
      title: 'Aufgabe bestätigt!',
      body: 'Deine Aufgabe wurde genehmigt. Du hast {coins} Münzen verdient.',
    },
  },

  bountyOffered: {
    en: {
      title: 'Bounty offered on a shift!',
      body: 'Someone is offering {coins} coins for someone to take their activity.',
    },
    es: {
      title: '¡Recompensa ofrecida por un turno!',
      body: 'Alguien ofrece {coins} monedas para que otra persona asuma su actividad.',
    },
    fr: {
      title: 'Prime offerte sur un créneau !',
      body: "Quelqu'un offre {coins} pièces pour reprendre son activité.",
    },
    de: {
      title: 'Prämie für eine Schicht angeboten!',
      body: 'Jemand bietet {coins} Münzen für die Übernahme einer Aufgabe.',
    },
  },

  invitationAccepted: {
    en: {
      title: 'Invitation accepted',
      body: '{name} joined your family.',
    },
    es: {
      title: 'Invitación aceptada',
      body: '{name} se ha unido a tu familia.',
    },
    fr: {
      title: 'Invitation acceptée',
      body: '{name} a rejoint votre famille.',
    },
    de: {
      title: 'Einladung angenommen',
      body: '{name} ist deiner Familie beigetreten.',
    },
  },

  memberJoinedByLink: {
    en: {
      title: 'New member joined',
      body: '{name} joined your family via invite link.',
    },
    es: {
      title: 'Nuevo miembro en la familia',
      body: '{name} se ha unido a tu familia mediante un enlace de invitación.',
    },
    fr: {
      title: 'Nouveau membre dans la famille',
      body: "{name} a rejoint votre famille via un lien d'invitation.",
    },
    de: {
      title: 'Neues Familienmitglied',
      body: '{name} ist deiner Familie über einen Einladungslink beigetreten.',
    },
  },

  familyDeletionRequested: {
    en: {
      title: 'Family deletion requested',
      body: 'A caregiver has requested to delete the family. Your approval is needed.',
    },
    es: {
      title: 'Eliminación de la familia solicitada',
      body: 'Una persona cuidadora ha solicitado eliminar la familia. Se necesita tu aprobación.',
    },
    fr: {
      title: 'Suppression de la famille demandée',
      body: 'Un aidant a demandé la suppression de la famille. Votre approbation est requise.',
    },
    de: {
      title: 'Löschung der Familie beantragt',
      body: 'Ein Betreuender hat die Löschung der Familie beantragt. Deine Bestätigung ist erforderlich.',
    },
  },

  coverageRequestWaiting: {
    en: {
      title: 'Someone asked you to cover',
      body: '"{title}" on {when}.',
    },
    es: {
      title: 'Te han pedido cubrir',
      body: '«{title}» el {when}.',
    },
    fr: {
      title: 'On vous demande de couvrir',
      body: '« {title} » le {when}.',
    },
    de: {
      title: 'Bitte um Vertretung',
      body: '„{title}“ am {when}.',
    },
  },

  personalTimeCovered: {
    en: {
      title: 'Your personal time is covered',
      body: '"{title}" on {when} was accepted.',
    },
    es: {
      title: 'Tu tiempo personal está cubierto',
      body: 'Se aceptó «{title}» el {when}.',
    },
    fr: {
      title: 'Votre temps personnel est couvert',
      body: '« {title} » le {when} a été accepté.',
    },
    de: {
      title: 'Deine persönliche Zeit ist abgedeckt',
      body: '„{title}“ am {when} wurde angenommen.',
    },
  },

  personalTimeCoveredSeries: {
    en: {
      title: 'Your personal time is covered',
      body: '"{title}" was accepted — {created} of {total} times.',
    },
    es: {
      title: 'Tu tiempo personal está cubierto',
      body: 'Se aceptó «{title}» — {created} de {total} veces.',
    },
    fr: {
      title: 'Votre temps personnel est couvert',
      body: '« {title} » a été accepté — {created} sur {total} fois.',
    },
    de: {
      title: 'Deine persönliche Zeit ist abgedeckt',
      body: '„{title}“ wurde angenommen — {created} von {total} Terminen.',
    },
  },

  personalTimeDeclined: {
    en: {
      title: 'Personal time declined',
      body: 'Nobody can cover "{title}" on {when}.',
    },
    es: {
      title: 'Tiempo personal no cubierto',
      body: 'Nadie puede cubrir «{title}» el {when}.',
    },
    fr: {
      title: 'Temps personnel refusé',
      body: 'Personne ne peut couvrir « {title} » le {when}.',
    },
    de: {
      title: 'Persönliche Zeit abgelehnt',
      body: 'Niemand kann „{title}“ am {when} übernehmen.',
    },
  },

  noticeInactive: {
    en: {
      title: 'Is your family still using CareCoins?',
      body: 'Your family has been quiet for a while. Open the app to keep it active.',
    },
    es: {
      title: '¿Tu familia sigue usando CareCoins?',
      body: 'Tu familia lleva un tiempo sin actividad. Abre la app para mantenerla activa.',
    },
    fr: {
      title: 'Votre famille utilise-t-elle toujours CareCoins ?',
      body: "Votre famille n'a pas été active depuis un moment. Ouvrez l'application pour la garder active.",
    },
    de: {
      title: 'Nutzt deine Familie noch CareCoins?',
      body: 'In deiner Familie war es länger ruhig. Öffne die App, um sie aktiv zu halten.',
    },
  },

  emailInviteSubject: {
    en: {
      title: "You've been invited to join {familyName} on CareCoins",
      body: "You've been invited to join {familyName} on CareCoins",
    },
    es: {
      title: 'Te han invitado a unirte a {familyName} en CareCoins',
      body: 'Te han invitado a unirte a {familyName} en CareCoins',
    },
    fr: {
      title: 'Vous avez été invité(e) à rejoindre {familyName} sur CareCoins',
      body: 'Vous avez été invité(e) à rejoindre {familyName} sur CareCoins',
    },
    de: {
      title: 'Du wurdest eingeladen, {familyName} auf CareCoins beizutreten',
      body: 'Du wurdest eingeladen, {familyName} auf CareCoins beizutreten',
    },
  },

  emailInviteGreetingNamed: {
    en: {
      title: 'Hi {toName},',
      body: 'Hi {toName},',
    },
    es: {
      title: 'Hola, {toName}:',
      body: 'Hola, {toName}:',
    },
    fr: {
      title: 'Bonjour {toName},',
      body: 'Bonjour {toName},',
    },
    de: {
      title: 'Hallo {toName},',
      body: 'Hallo {toName},',
    },
  },

  emailInviteGreetingGeneric: {
    en: {
      title: 'Hi,',
      body: 'Hi,',
    },
    es: {
      title: 'Hola:',
      body: 'Hola:',
    },
    fr: {
      title: 'Bonjour,',
      body: 'Bonjour,',
    },
    de: {
      title: 'Hallo,',
      body: 'Hallo,',
    },
  },

  emailInviteBody: {
    en: {
      title: "You're invited!",
      body: '<strong>{inviterName}</strong> has invited you to join the <strong>{familyName}</strong> family on <strong>CareCoins</strong>.',
    },
    es: {
      title: '¡Te han invitado!',
      body: '<strong>{inviterName}</strong> te ha invitado a unirte a la familia <strong>{familyName}</strong> en <strong>CareCoins</strong>.',
    },
    fr: {
      title: 'Vous êtes invité(e) !',
      body: '<strong>{inviterName}</strong> vous a invité(e) à rejoindre la famille <strong>{familyName}</strong> sur <strong>CareCoins</strong>.',
    },
    de: {
      title: 'Du bist eingeladen!',
      body: '<strong>{inviterName}</strong> hat dich eingeladen, der Familie <strong>{familyName}</strong> auf <strong>CareCoins</strong> beizutreten.',
    },
  },

  emailInviteButton: {
    en: {
      title: 'Open CareCoins',
      body: 'Open CareCoins',
    },
    es: {
      title: 'Abrir CareCoins',
      body: 'Abrir CareCoins',
    },
    fr: {
      title: 'Ouvrir CareCoins',
      body: 'Ouvrir CareCoins',
    },
    de: {
      title: 'CareCoins öffnen',
      body: 'CareCoins öffnen',
    },
  },

  emailInviteFooter: {
    en: {
      title: "Sign in with this email address ({toEmail}) and you'll see the invitation waiting for you.",
      body: "Sign in with this email address ({toEmail}) and you'll see the invitation waiting for you.",
    },
    es: {
      title: 'Inicia sesión con esta dirección de correo ({toEmail}) y verás la invitación esperándote.',
      body: 'Inicia sesión con esta dirección de correo ({toEmail}) y verás la invitación esperándote.',
    },
    fr: {
      title: "Connectez-vous avec cette adresse e-mail ({toEmail}) et vous verrez l'invitation qui vous attend.",
      body: "Connectez-vous avec cette adresse e-mail ({toEmail}) et vous verrez l'invitation qui vous attend.",
    },
    de: {
      title: 'Melde dich mit dieser E-Mail-Adresse an ({toEmail}) und du siehst die Einladung.',
      body: 'Melde dich mit dieser E-Mail-Adresse an ({toEmail}) und du siehst die Einladung.',
    },
  },
};

function formatWhen(when, lang, timeZone) {
  const date = when instanceof Date ? when : new Date(when);
  const locale = LOCALES[lang] || LOCALES.en;
  const tz = timeZone || DEFAULT_TIME_ZONE;
  const options = {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz,
    hour12: lang === 'en',
  };
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: DEFAULT_TIME_ZONE }).format(date);
  }
}

function interpolate(text, params) {
  if (!text || !params) return text;
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
    return params[name] !== undefined ? String(params[name]) : match;
  });
}

export function render(key, lang, params = {}, timeZone = null) {
  const entry = MESSAGES[key];
  if (!entry) {
    throw new Error(`Unknown message key: ${key}`);
  }

  const targetLang = (lang && entry[lang]) ? lang : 'en';
  const template = entry[targetLang] || entry.en;

  const renderedParams = { ...params };
  if (params && params.when) {
    renderedParams.when = formatWhen(params.when, targetLang, timeZone);
  }

  return {
    title: interpolate(template.title, renderedParams),
    body: interpolate(template.body, renderedParams),
  };
}
