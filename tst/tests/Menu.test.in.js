const CaughtStatus = {};
import "src/lib/Menu.js";

// The game listens for clicks that bubble to the document to dismiss open dropdowns.
const MouseEvent = Event;
const button = new EventTarget();
const document = { getElementById: () => button };
const Automation = { Utils: { LocalStorage: { getValue: () => String(enabled) } } };
let enabled = false;

test("automatic gym toggles run button handlers without bubbling to the game", () =>
{
    const clicks = [];
    button.disabled = true;
    button.click = () => button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    button.addEventListener("click", event =>
    {
        if (!button.disabled)
        {
            enabled = !enabled;
        }
        clicks.push(event.bubbles);
    });

    AutomationMenu.forceAutomationState("Gym-FightEnabled", true);
    expect(enabled).toBe(true);
    expect(button.disabled).toBe(true);

    AutomationMenu.forceAutomationState("Gym-FightEnabled", true);
    AutomationMenu.forceAutomationState("Gym-FightEnabled", false);
    expect(enabled).toBe(false);
    expect(clicks).toEqual([false, false]);
});
