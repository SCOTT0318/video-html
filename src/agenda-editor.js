export function mountAgendaEditor() {
  const save = document.getElementById("store-agenda");
  const cards = [...document.querySelectorAll("[data-agenda-edit]")].map(button => {
    const { agendaEdit } = button.dataset;
    return {
      button,
      field: document.getElementById(agendaEdit),
      preview: document.getElementById(agendaEdit + "-preview")
    };
  });

  function updateSaveControl() {
    save.hidden = cards.every(({ field }) => field.hidden);
  }

  function showReadOnly(closedCards) {
    const focused = document.activeElement;
    for (const { button, field, preview } of closedCards) {
      preview.textContent = field.value;
      field.hidden = true;
      preview.hidden = false;
      button.hidden = false;
      button.setAttribute("aria-expanded", "false");
    }
    updateSaveControl();

    const focusCard = closedCards.find(({ field }) => field === focused)
      ?? (focused === save && save.hidden ? closedCards[0] : undefined);
    focusCard?.button.focus();
  }

  for (const { button, field, preview } of cards) {
    button.addEventListener("click", () => {
      field.hidden = false;
      preview.hidden = true;
      button.setAttribute("aria-expanded", "true");
      button.hidden = true;
      updateSaveControl();
      field.focus();
    });
    field.addEventListener("input", () => {
      preview.textContent = field.value;
    });
  }

  function showCurrent() {
    showReadOnly(cards);
  }

  function finishSaved(data) {
    const savedCards = cards.filter(({ field }) => !field.hidden && field.value === data[field.id]);
    showReadOnly(savedCards);
  }

  showCurrent();
  return { finishSaved, showCurrent };
}
