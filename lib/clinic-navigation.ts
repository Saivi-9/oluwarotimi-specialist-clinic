type CommandLikeEvent = Event & {
  command?: string;
  source?: Element | null;
};

/** Synchronize active-section navigation state with native scroll-target-group or IntersectionObserver fallback. */
export function installClinicScrollspy(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return () => {};

  const navLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('.nav-links a[href^="#"]'));
  if (navLinks.length === 0) return () => {};

  const supportsScrollTargetGroup = Boolean(view.CSS?.supports?.('scroll-target-group: auto'));

  if (supportsScrollTargetGroup) {
    const syncAriaCurrent = () => {
      let currentLink: Element | null = null;
      try {
        currentLink = root.querySelector('.nav-links a:target-current');
      } catch {
        currentLink = null;
      }
      for (const link of navLinks) {
        link.setAttribute('aria-current', link === currentLink ? 'true' : 'false');
      }
    };

    syncAriaCurrent();
    doc.addEventListener('scrollend', syncAriaCurrent);
    return () => {
      doc.removeEventListener('scrollend', syncAriaCurrent);
    };
  }

  if (!view.IntersectionObserver) return () => {};

  const sections = navLinks
    .map((link) => {
      const id = link.getAttribute('href')?.slice(1) ?? '';
      return id ? doc.getElementById(id) : null;
    })
    .filter((section): section is HTMLElement => Boolean(section));

  if (sections.length === 0) return () => {};

  const observer = new view.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.getAttribute('id');
        if (!id) continue;
        for (const link of navLinks) {
          const isActive = link.getAttribute('href') === `#${id}`;
          link.classList.toggle('target-current', isActive);
          link.setAttribute('aria-current', isActive ? 'true' : 'false');
        }
      }
    },
    { rootMargin: '-50% 0px -50% 0px', threshold: 0 },
  );

  for (const section of sections) {
    observer.observe(section);
  }

  return () => {
    observer.disconnect();
  };
}

/** Wire declarative command="--copy" buttons with Async Clipboard API and accessible status feedback. */
export function installClinicCopyButtons(root: HTMLElement, feedbackMs = 2200): () => void {
  const doc = root.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return () => {};

  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  let lastMessage = '';

  function report(button: HTMLElement, ok: boolean) {
    const tip = button.nextElementSibling as HTMLElement | null;
    const existing = timers.get(button);
    if (existing !== undefined) clearTimeout(existing);

    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastMessage) message += '\u00A0';
    lastMessage = message;

    if (tip) tip.textContent = '';
    void button.offsetWidth;
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');

    const writeTip = () => {
      if (tip) tip.textContent = message;
    };
    if (typeof view?.requestAnimationFrame === 'function') {
      view.requestAnimationFrame(writeTip);
    } else {
      writeTip();
    }

    const timer = setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      if (tip) tip.textContent = '';
      timers.delete(button);
    }, feedbackMs);
    timers.set(button, timer);
  }

  async function copy(button: HTMLElement, target: HTMLElement) {
    const isField = typeof target.matches === 'function' && target.matches('input, textarea');
    const raw = isField
      ? (target as HTMLInputElement | HTMLTextAreaElement).value
      : (target.innerText ?? target.textContent ?? '');
    const text = raw.trim();
    if (!text) return;

    try {
      const clipboard = view?.navigator?.clipboard;
      if (!clipboard?.writeText) throw new Error('Clipboard unavailable');
      await clipboard.writeText(text);
      report(button, true);
    } catch {
      report(button, false);
    }
  }

  const supportsCommandEvent = 'CommandEvent' in view;

  if (supportsCommandEvent) {
    const onCommand = (event: Event) => {
      const cmdEvent = event as CommandLikeEvent;
      if (!cmdEvent.command?.startsWith('--copy')) return;
      const button = cmdEvent.source as HTMLElement | null | undefined;
      const target = cmdEvent.target as HTMLElement | null;
      if (!button || !target || !root.contains(button)) return;
      void copy(button, target);
    };
    doc.addEventListener('command', onCommand, true);
    return () => {
      doc.removeEventListener('command', onCommand, true);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }

  const onClick = (event: Event) => {
    if (event.defaultPrevented) return;
    const rawTarget = event.target as Element | null;
    const button = rawTarget?.closest?.('button[command^="--copy"]') as HTMLElement | null;
    if (!button || !root.contains(button)) return;
    const targetId = button.getAttribute('commandfor');
    if (!targetId) return;
    const target = doc.getElementById(targetId);
    if (target) void copy(button, target);
  };

  doc.addEventListener('click', onClick);
  return () => {
    doc.removeEventListener('click', onClick);
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
  };
}
