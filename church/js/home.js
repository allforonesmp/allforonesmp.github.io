import { listServices, settings, storage } from "./store.js";
import { count, el, icon, lengthOf, longDate } from "./ui.js";

function numberCards(time) {
  const digits = String(new Date(time).getDate()).padStart(2, " ").split("");
  return el("span", { class: "digits", "aria-hidden": "true" }, digits.map((digit) => el("span", { class: digit === " " ? "digit blank" : "digit" }, digit)));
}

function row(service) {
  const marks = service.marks || 0;
  return el(
    "li",
    {},
    el(
      "a",
      { class: "slot", href: `#/service/${service.id}` },
      numberCards(service.startedAt),
      el("span", { class: "slot-text" }, el("strong", {}, service.title), el("span", {}, `${longDate(service.startedAt)}, ${lengthOf(service.endedAt - service.startedAt)}`)),
      marks > 0 && el("span", { class: "slot-marks" }, icon("ribbon"), el("span", {}, String(marks)), el("span", { class: "hidden" }, marks === 1 ? " mark" : " marks"))
    )
  );
}

export async function homePage({ start }) {
  const services = await listServices();
  const board = services.length
    ? el("ul", { class: "board" }, services.map(row))
    : el(
        "div",
        { class: "board empty" },
        el("div", { class: "slot" }, el("span", { class: "digits", "aria-hidden": "true" }, el("span", { class: "digit blank" }), el("span", { class: "digit blank" })), el("p", {}, "Each service you listen to is kept here, on this phone."))
      );

  const node = el(
    "div",
    { class: "home" },
    el("header", { class: "home-head" }, el("h1", { tabindex: "-1" }, "Church Captions"), el("p", {}, "Put your phone down and read what is being said.")),
    el("button", { type: "button", class: "start", onclick: start }, icon("mic"), el("span", {}, "Start listening")),
    !storage.works && el("p", { class: "plain-note" }, "This browser is in private mode, so services will be lost when you close it. Open this page in a normal window to keep them."),
    !settings.setupDone &&
      el(
        "a",
        { class: "prepare", href: "#/setup" },
        el("strong", {}, "Get this phone ready"),
        el("span", {}, "Do this once at home. After that it works in church without internet.")
      ),
    el("section", { "aria-labelledby": "past" }, el("h2", { id: "past" }, "Past services"), services.length > 0 && el("p", { class: "hidden" }, count(services.length, "service")), board),
    el(
      "nav",
      { class: "home-links", "aria-label": "Settings" },
      el("a", { class: "button quiet", href: "#/look" }, el("span", {}, "Text and colours")),
      el("a", { class: "button quiet", href: "#/voice" }, el("span", {}, "Reading voice")),
      el("a", { class: "button quiet", href: "#/tips" }, el("span", {}, "Tips for church")),
      el("a", { class: "button quiet", href: "#/helper" }, el("span", {}, "Settings for a helper"))
    )
  );
  return { node };
}

export function tipsPage(page) {
  const tip = (title, text) => el("li", {}, el("strong", {}, title), el("p", {}, text));
  return {
    node: page(
      "Tips for church",
      el(
        "ul",
        { class: "tips" },
        tip("Sit near a loudspeaker", "The closer the phone is to the sound, the fewer mistakes it makes."),
        tip("Put the phone down", "Rest it on the pew or a book with nothing covering the bottom edge. That is where it hears from."),
        tip("Turn the volume down", "Use the buttons on the side of the phone so it stays silent."),
        tip("Charge it first", "The screen stays on the whole time, so start with a full battery."),
        tip("Press Mark this when you hear something good", "It puts a red ribbon beside those words so you can find them later. You can also touch any words to mark them."),
        tip("Scroll up if you missed something", "It keeps listening. Press Back to live when you are ready.")
      )
    )
  };
}
