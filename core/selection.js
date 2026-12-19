// Il doppio tocco sulle carte (sezione 04). Il primo tocco seleziona e non spende nulla; il secondo, entro la
// finestra, sceglie dove applicare l'effetto. Ogni spazio della mano ha la sua selezione, legata alla copia
// che c'era al primo tocco: un dito rimasto sullo schermo non gioca la carta appena pescata.

export function createSelection(window) { return { window, slots: [null, null, null] }; }

export function isSelected(sel, slot, uid, now) {
  const cur = sel.slots[slot];
  return !!cur && cur.uid === uid && now - cur.at <= sel.window;
}

// cell: { col, row } del contatto dentro il riquadro della carta, ciascuno 0..2.
export function tap(sel, slot, uid, shape, cell, now) {
  if (isSelected(sel, slot, uid, now)) {
    const at = sel.slots[slot].at;
    sel.slots[slot] = null;
    const place = shape === 'cell' ? cell.row * 3 + cell.col : shape === 'column' ? cell.col : shape === 'row' ? cell.row : 0;
    return { type: 'play', slot, place, elapsed: now - at };
  }
  sel.slots[slot] = { uid, at: now };
  return { type: 'select', slot };
}

// Da chiamare a ogni fotogramma: annulla le selezioni scadute o rimaste su una copia che non c'è più.
export function expire(sel, handUids, now) {
  const cancelled = [];
  sel.slots.forEach((cur, slot) => {
    if (cur && (now - cur.at > sel.window || cur.uid !== handUids[slot])) { sel.slots[slot] = null; cancelled.push(slot); }
  });
  return cancelled;
}
