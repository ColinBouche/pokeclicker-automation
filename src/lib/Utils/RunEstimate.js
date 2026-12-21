// Snapshot the remaining work once per decision. Never generate opponents,
// move the player, equip a ball or roll loot while evaluating alternatives.
class AutomationRunEstimate
{
    defeatedHP = 0;
    floors = [];
    attacks = new Map();

    constructor(timer, enemy)
    {
        this.addFloor();
        if (timer === GymRunner && GymBattle.gym)
        {
            const team = GymBattle.gym.getPokemonList();
            const index = GymBattle.index();
            this.defeatedHP = team.slice(0, index).reduce((hp, member) => hp + member.maxHealth, 0);
            for (const member of team.slice(index + 1))
            {
                this.addFight(member.getBaseData(), member.maxHealth);
            }
        }
        else if (timer === DungeonRunner && DungeonRunner.map)
        {
            this.dungeon(enemy);
        }
    }

    addFloor()
    {
        this.floor = { delay: 0, fights: [] };
        this.floors.push(this.floor);
    }

    addFight(data, hp, count = 1)
    {
        const key = [data.type1, data.type2].join(",");
        if (!this.attacks.has(key))
        {
            this.attacks.set(key, App.game.party.calculatePokemonAttack(data.type1, data.type2));
        }
        this.floor.fights.push({ hp, attack: this.attacks.get(key), count });
    }

    // Each new opponent starts its own party attack counter. A ladder's
    // extra time can only be used after the preceding floor is complete.
    requiredTime(current, click, multiplier, interval)
    {
        let elapsed = current;
        let required = 0;
        for (const floor of this.floors)
        {
            elapsed += floor.delay;
            for (const fight of floor.fights)
            {
                const attack = Math.round(fight.attack * multiplier);
                elapsed += fight.count * AutomationBattleItems.defeatTime(fight.hp, click, attack, interval, GameConstants.BATTLE_TICK);
            }
            required = Math.max(required, elapsed);
            if (floor !== this.floor) elapsed -= GameConstants.DUNGEON_LADDER_BONUS;
        }
        return required;
    }

    // Actual damage per countdown millisecond already includes movement and
    // catch delays. Only remaining HP belongs in this projection.
    timeAtPace(currentHP, damage, elapsed)
    {
        if (damage <= 0 || elapsed <= 0) return null;
        let hp = currentHP;
        let required = 0;
        for (const [index, floor] of this.floors.entries())
        {
            for (const fight of floor.fights) hp += fight.hp * fight.count;
            const extra = index ? index * GameConstants.DUNGEON_LADDER_BONUS : 0;
            required = Math.max(required, hp * elapsed / damage - extra);
        }
        return required;
    }

    catchDelay(data, encounter, shiny, shadow, bossBall = GameConstants.Pokeball.None)
    {
        const balls = App.game.pokeballs;
        const ball = bossBall !== GameConstants.Pokeball.None && balls.pokeballs[bossBall]?.quantity() > 0
            ? bossBall : balls.calculatePokeballToUse(data.id, shiny, shadow, encounter);
        return ball === GameConstants.Pokeball.None ? 0 : balls.calculateCatchTime(ball);
    }

    trainer(team, start, boss, count, bossBall)
    {
        for (const member of team.slice(start))
        {
            const data = member.getBaseData();
            const base = boss ? member.maxHealth : DungeonRunner.dungeon.baseHealth / Math.pow(team.length, 0.75);
            this.addFight(data, Math.floor(base * (1 + this.chests / 5)), count);
            if (member.shadow === GameConstants.ShadowStatus.Shadow)
            {
                this.floor.delay += count * this.catchDelay(data, EncounterType.trainer, !!member.shiny, true, bossBall);
            }
        }
    }

    // Future encounters are rolled on entry. Average the times for each
    // eligible outcome, including the entire team when a trainer is rolled.
    encounters(count, boss, bossBall)
    {
        if (!count) return;
        const dungeon = DungeonRunner.dungeon;
        const pool = boss ? dungeon.availableBosses() : dungeon.availableMinions();
        const weights = boss ? dungeon.bossWeightList : dungeon.weightList;
        const total = weights.reduce((sum, weight) => sum + weight, 0);
        pool.forEach((entry, index) =>
        {
            if (!weights[index]) return;
            const expected = count * weights[index] / total;
            if (entry.getTeam)
            {
                this.trainer(entry.getTeam(), 0, boss, expected, bossBall);
                return;
            }
            const name = typeof entry === "string" ? entry : entry.pokemon ?? entry.name;
            const data = PokemonHelper.getPokemonByName(name);
            const base = boss ? entry.baseHealth : dungeon.baseHealth;
            this.addFight(data, Math.floor(base * (1 + this.chests / 5)), expected);
            const encounter = boss ? EncounterType.dungeonBoss : EncounterType.dungeon;
            this.floor.delay += expected * this.catchDelay(data, encounter, false, false, bossBall);
        });
    }

    dungeon(enemy)
    {
        const map = DungeonRunner.map;
        const strategy = Automation.Dungeon.explorationStrategy();
        const trainer = DungeonBattle.trainer();
        const boss = DungeonRunner.fightingBoss();
        this.chests = DungeonRunner.chestsOpened();
        if (enemy)
        {
            const shadow = enemy.shadow === GameConstants.ShadowStatus.Shadow;
            if (!trainer || shadow)
            {
                this.floor.delay += this.catchDelay(enemy, enemy.encounterType, enemy.shiny, shadow);
            }
        }
        if (trainer)
        {
            // The game advances the trainer index before starting a catch.
            this.trainer(trainer.getTeam(), DungeonBattle.trainerPokemonIndex() + (enemy ? 1 : 0), boss, 1);
        }
        if (boss || DungeonRunner.defeatedBoss()) return;

        const board = map.board();
        const position = map.playerPosition();
        for (let floor = position.floor; floor < board.length; floor++)
        {
            if (floor !== position.floor) this.addFloor();
            const route = this.explore(board[floor], strategy, floor === board.length - 1, floor === position.floor ? position : null);
            // One action per dungeon tick, including each chest and the exit.
            this.floor.delay += (route.moves + route.chests.length + 1) * GameConstants.DUNGEON_TICK;
            this.encounters(route.fights, false);
            for (const chest of route.chests)
            {
                this.chests++;
                const name = chest.metadata.loot?.loot;
                if (DungeonRunner.dungeon.mimicList.includes(name))
                {
                    const data = PokemonHelper.getPokemonByName(name);
                    this.addFight(data, Math.floor(2 * DungeonRunner.dungeon.baseHealth * (1 + this.chests / 5)));
                    this.floor.delay += this.catchDelay(data, EncounterType.mimic, false, false);
                }
            }
        }
        if (!strategy.skipBoss) this.encounters(1, true, strategy.bossBall);
    }

    explore(rows, strategy, lastFloor, position)
    {
        const types = GameConstants.DungeonTileType;
        const flash = DungeonRunner.map.flash;
        const grid = rows.map((row, y) => row.map((tile, x) => ({
            x, y, tile, isVisible: tile.isVisible, isVisited: tile.isVisited
        })));
        const cells = grid.flat();
        const neighbours = ({ x, y }) => [grid[y - 1]?.[x], grid[y + 1]?.[x], grid[y][x - 1], grid[y][x + 1]].filter(Boolean);
        const isEnemy = cell => cell.tile.type() === types.enemy;
        const exit = cells.find(cell => [types.ladder, types.boss].includes(cell.tile.type()));
        const needExit = !lastFloor || !strategy.skipBoss;
        const chests = cells.filter(cell => cell.tile.type() === types.chest && strategy.collect(cell.tile));
        const result = { moves: 0, fights: 0, chests: [] };
        const reachable = cell => cell.isVisited || neighbours(cell).some(other => other.isVisited);
        const found = cell => cell.isVisited || (flash && cell.isVisible && reachable(cell));
        const visit = cell =>
        {
            result.moves++;
            if (!cell.isVisited && isEnemy(cell)) result.fights++;
            cell.isVisited = cell.isVisible = true;
        };

        const entrance = cells.find(cell => cell.tile.type() === types.entrance);
        if (flash)
        {
            // Apply the game's flashlight pattern to a private visibility map.
            if (entrance) flash.apply([grid], { x: entrance.x, y: entrance.y, floor: 0 });
            while ((!strategy.avoidFights && cells.some(cell => isEnemy(cell) && !cell.isVisited))
                || (needExit && exit && !found(exit)) || chests.some(cell => !found(cell)))
            {
                const candidates = cells.filter(cell => !cell.isVisited && cell.isVisible && reachable(cell));
                const next = Automation.Dungeon.nextFlashCell(candidates, neighbours);
                if (!next) break;
                visit(next);
                flash.apply([grid], { x: next.x, y: next.y, floor: 0 });
            }
        }
        else
        {
            // Without Flash the runner sweeps alternating rows. It cannot
            // bypass an encounter on the way to a chest or the exit.
            let point = position ?? entrance;
            while (point)
            {
                if (strategy.avoidFights && ((exit && found(exit)) || (!needExit && chests.every(found)))) break;
                point = Automation.Dungeon.nextNormalCell(grid, point);
                if (point) visit(grid[point.y][point.x]);
            }
        }
        result.chests = chests.filter(found).map(cell => cell.tile);
        return result;
    }
}
