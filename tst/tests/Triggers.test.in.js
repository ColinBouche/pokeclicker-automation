import "src/lib/Triggers.js";
import "tst/stubs/observable.stub.js";

const App = { game: { statistics: { secondsPlayed: observable(0) } } };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("a defeat and its rewards produce one callback with the final balance", () =>
{
    const defeats = observable(0);
    const gems = observable(0);
    const run = jest.fn(() => gems(gems() - 1));
    const watcher = AutomationTriggers.watch([defeats, gems], run);
    defeats(1);
    gems(10);
    gems(15);
    expect(run).not.toHaveBeenCalled();
    jest.runAllTimers();
    expect(run).toHaveBeenCalledTimes(1);
    expect(gems()).toBe(14);
    watcher.dispose();
});

test("rapid changes are throttled without losing the last update", () =>
{
    const value = observable(0);
    const run = jest.fn(() => value());
    const watcher = AutomationTriggers.watch([value], run, { initial: true, minDelay: 100 });
    jest.advanceTimersByTime(0);
    value(1);
    jest.advanceTimersByTime(99);
    value(2);
    expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(run).toHaveLastReturnedWith(2);
    watcher.dispose();
});

test("disposal cancels pending work and releases both progress and clock subscriptions", () =>
{
    const source = observable(false);
    const run = jest.fn();
    const watcher = AutomationTriggers.watch([source], run, { everySeconds: 1 });
    source(true);
    watcher.dispose();
    watcher.dispose();
    App.game.statistics.secondsPlayed(1);
    jest.runAllTimers();
    expect(run).not.toHaveBeenCalled();
    expect(source.listenerCount()).toBe(0);
    expect(App.game.statistics.secondsPlayed.listenerCount()).toBe(0);
});

import "src/lib/Hatchery.js";

test("the hatchery responds to defeats and egg changes, and stops when disabled", () =>
{
    const egg = observable(null);
    const defeats = observable(0);
    App.game.breeding = { canAccess: () => true, eggList: [egg] };
    App.game.statistics.totalPokemonDefeated = defeats;
    const run = jest.spyOn(AutomationHatchery, "__internal__hatcheryLoop").mockImplementation(() => {});
    AutomationHatchery.toggleAutoHatchery(true);
    AutomationHatchery.toggleAutoHatchery(true);
    expect(run).toHaveBeenCalledTimes(1);
    defeats(1);
    jest.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(2);
    egg({});
    jest.advanceTimersByTime(250);
    expect(run).toHaveBeenCalledTimes(3);
    defeats(2);
    AutomationHatchery.toggleAutoHatchery(false);
    jest.runAllTimers();
    expect(run).toHaveBeenCalledTimes(3);
    expect(egg.listenerCount()).toBe(0);
    expect(defeats.listenerCount()).toBe(0);
    run.mockRestore();
});
