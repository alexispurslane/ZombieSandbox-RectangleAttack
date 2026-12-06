import ControlHandler from './ControlHandler.js';
import GridHandler from './GridHandler.js';
import PlayerHandler from './PlayerHandler.js';
import EnemyHandler from './EnemyHandler.js';
import ShotHandler from './ShotHandler.js';
import DustHandler from './DustHandler.js';
import BloodHandler from './BloodHandler.js';
import ViewHandler from './ViewHandler.js';
import {
    BLOCK_SIZE,
    HORIZON,
    LEVEL_HEIGHT,
    LEVEL_WIDTH,
    LIGHT_RADIUS,
    LIGHT_STEPS,
    fontFamily,
} from './constants.js';
import {
    BLOCK_INTS,
    BLOCK_RGBA,
    FIRE_RGBA,
    isShadowProductingBlock,
} from './blocks.js';

const RenderHandler = {
    /**
     * Initialize the renderer. Sets up camera, lighting, and the castedLight grid.
     * Called once by Game.startGame().
     *
     * @param {object} game - The Game singleton (provides canvas, batch, context, etc.)
     */
    init(game) {
        this.sunMoonArcRadius = game.canvas.height - 40;
        this.game = game;
        this.canvas = game.canvas;
        this.batch = game.batch;
        this.context = game.context;
        this.timeRatio = (Math.PI * 2) / game.dayLength;
        this.lights = [];
        this.castedLight = [];
        this.weaponPills = [];
        this.restartBtn = null;

        // Camera shake state
        this.shakeTimer = 0;
        this.shakeDuration = 0;
        this.shakeFrequency = 0;
        this.shakeAmplitude = 0;

        for (var i = 0; i < LEVEL_WIDTH; i++) {
            this.castedLight[i] = [];
            for (var j = 0; j < LEVEL_HEIGHT; j++) {
                this.castedLight[i][j] = 1.0;
            }
        }
    },

    /**
     * Start a camera shake / earthquake effect.
     * @param {number} duration   - How many frames the shake lasts
     * @param {number} frequency  - Oscillations per frame (controls jitter speed)
     * @param {number} amplitude  - Maximum pixel displacement at the start of the shake
     */
    shake(duration, frequency, amplitude) {
        this.shakeTimer = 0;
        this.shakeDuration = duration;
        this.shakeFrequency = frequency;
        this.shakeAmplitude = amplitude;
    },

    /**
     * Main render loop entry point. Called every frame by Game.enterFrame().
     * Computes the camera offset and visible tile range, then draws in order:
     *   1. Background (sky gradient, sun, moon, ground fill) — batched
     *   2. Map blocks with baked-in shadow — batched
     *   3. Player, zombies, shots, dust, blood — batched
     *   4. Map overdraw (water, clouds, grass, shimmer) — batched
     *   5. Depth darkness overlay — batched
     *   6. batch.flush() — one GPU draw call for everything above
     *   7. UI (text, laser, reticle) — drawn on the 2D overlay canvas
     */
    enterFrame() {
        this.offsetX = this.canvas.width * 0.5 - ViewHandler.x;
        this.offsetY = this.canvas.height * 0.5 - ViewHandler.y;

        // Apply camera shake offset
        if (this.shakeTimer < this.shakeDuration) {
            var progress = this.shakeTimer / this.shakeDuration;
            var envelope = 1 - progress; // linear decay
            var currentAmp = this.shakeAmplitude * envelope;
            var t = this.shakeTimer * this.shakeFrequency * Math.PI * 2;
            // Two out-of-phase sinusoids with random sign flips give a jittery feel
            this.offsetX += Math.sin(t) * currentAmp * (this.shakeTimer % 2 === 0 ? 1 : -1);
            this.offsetY += Math.cos(t * 1.3 + 0.7) * currentAmp * (this.shakeTimer % 3 === 0 ? 1 : -1);
            this.shakeTimer++;
        }

        this.startX = Math.max((-this.offsetX / BLOCK_SIZE) | 0, 0);
        this.endX = Math.min(
            this.startX + Math.ceil(this.canvas.width / BLOCK_SIZE) + 1,
            LEVEL_WIDTH
        );
        this.startY = Math.max((-this.offsetY / BLOCK_SIZE) | 0, 0);
        this.endY = Math.min(
            this.startY + Math.ceil(this.canvas.height / BLOCK_SIZE) + 2,
            LEVEL_HEIGHT
        );

        this.darkness =
            0.5 *
            (PlayerHandler.y / BLOCK_SIZE > HORIZON
                ? (PlayerHandler.y / BLOCK_SIZE - HORIZON) /
                (LEVEL_HEIGHT - HORIZON)
                : 0.0);

        // Clear WebGL canvas
        this.batch.clear(0, 0, 0, 1);
        // Clear 2D overlay
        this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);

        this.drawBackground(this.game.time * this.timeRatio);

        this.drawMap();

        this.drawPlayer();

        this.drawZombies();

        this.drawShots();

        this.drawDust();

        this.drawBlood();

        // Draws water, clouds, and grass on top
        this.drawMapOverDraw();

        // Darken things if you're very deep
        var depth = Math.min(
            Math.cos(this.game.time * this.timeRatio) + 0.3,
            0.5
        );
        if (depth > 0) {
            this.batch.pushRect(
                0,
                0,
                this.canvas.width,
                this.canvas.height,
                0,
                0,
                0,
                depth
            );
        }

        // Flush all batched rectangles to the GPU in one draw call
        this.batch.flush();

        // Draw UI text/lines on the 2D overlay (after batch flush so it's on top)
        this.drawUI();
    },

    /**
     * Draw the sky gradient, sun, moon, and ground background.
     * All geometry is pushed to the batch as rectangles and circles.
     *
     * @param {number} time - Current time-of-day angle (radians),
     *   derived from game.time * timeRatio
     */
    drawBackground(time) {
        var i = Math.sin(time);
        var j = Math.cos(time);
        var depthVal =
            (LEVEL_HEIGHT -
                (ViewHandler.y / (LEVEL_HEIGHT * BLOCK_SIZE)) * 250) |
            0;
        var dist = ((j + 1) * 75) | 0;

        // Sky gradient (as horizontal strips pushed to the batch)
        var r1 = (77 + depthVal) / 255;
        var g1 = (117 + depthVal) / 255;
        var b1 = (179 + depthVal) / 255;
        var r2 = (127 + depthVal - dist) / 255;
        var g2 = (167 + depthVal - dist) / 255;
        var b2 = (228 + depthVal - dist) / 255;
        this.batch.pushGradientRect(
            0,
            0,
            this.canvas.width,
            this.canvas.height,
            r1,
            g1,
            b1,
            1,
            r2,
            g2,
            b2,
            1
        );

        // Sun
        var sunX = this.canvas.width * 0.5 + i * this.sunMoonArcRadius;
        var sunY = this.canvas.height + j * this.sunMoonArcRadius;
        this.batch.pushCircle(
            sunX,
            sunY,
            30,
            0xfe / 255,
            0xdb / 255,
            0x16 / 255,
            1
        );

        // Moon (crescent arc)
        var moonX = this.canvas.width * 0.5 + -i * this.sunMoonArcRadius;
        var moonY = this.canvas.height + -j * this.sunMoonArcRadius;
        this.batch.pushArc(moonX, moonY, 30, 1, 1, 1, 1, 1.2, 4.3416);

        // Ground background
        var groundY = Math.round(HORIZON * BLOCK_SIZE + this.offsetY);
        this.batch.pushRect(
            0,
            groundY,
            this.canvas.width,
            this.canvas.height - groundY,
            0x77 / 255,
            0x66 / 255,
            0x55 / 255,
            1
        );
        this.batch.pushRect(
            0,
            groundY,
            this.canvas.width,
            this.canvas.height - groundY,
            0,
            0,
            0,
            2 * this.darkness
        );
    },

    /**
     * Draw all visible map blocks with shadow baked directly into the RGBA color.
     * Single pass: for each shadow-producing block, the shadow multiplier is
     * computed from depth, casted light, and player proximity, then applied
     * to the block color (r *= (1 - shadowEffect)) before pushing one rect.
     * This replaces the old two-rect approach (one for color, one for shadow overlay).
     */
    drawMap() {
        for (var i = this.startX; i < this.endX; i++) {
            for (var j = this.startY; j < this.endY; j++) {
                this.castedLight[i][j] = 1.0;
            }
        }
        for (var i = 0; i < this.lights.length; i++) {
            var light = this.lights[i];
            for (
                var li = Math.ceil(light.x - LIGHT_RADIUS / 2 - 3);
                li < Math.ceil(light.x + LIGHT_RADIUS / 2 + 3);
                li++
            ) {
                for (
                    var lj = Math.ceil(light.y - LIGHT_RADIUS / 2 - 3);
                    lj < Math.ceil(light.y + LIGHT_RADIUS / 2 + 3);
                    lj++
                ) {
                    var dist =
                        Math.sqrt(
                            Math.pow(light.x - li, 2) +
                            Math.pow(light.y - lj, 2)
                        ) | 0;
                    if (dist < LIGHT_RADIUS) {
                        this.castedLight[li][lj] -= 1.0 - dist / LIGHT_RADIUS;
                    }
                }
            }
        }

        // Single pass: draw blocks with shadow baked into the color
        for (var i = this.startX; i < this.endX; i++) {
            var depth = 0;
            for (var j = 0; j < this.endY; j++) {
                var block = GridHandler.list[i][j];

                if (j >= this.startY) {
                    var X = Math.round(i * BLOCK_SIZE + this.offsetX);
                    var Y = Math.round(j * BLOCK_SIZE + this.offsetY);

                    if (
                        block !== false &&
                        block != BLOCK_INTS.water &&
                        block != BLOCK_INTS.cloud
                    ) {
                        var r, g, b, a;

                        if (block == BLOCK_INTS.platform) {
                            var c = BLOCK_RGBA[block];
                            r = c[0];
                            g = c[1];
                            b = c[2];
                            a = c[3];
                            this.batch.pushRect(
                                X,
                                Y,
                                BLOCK_SIZE,
                                BLOCK_SIZE * 0.25,
                                r,
                                g,
                                b,
                                a
                            );
                            this.batch.pushRect(
                                X,
                                Y + BLOCK_SIZE * 0.5,
                                BLOCK_SIZE,
                                BLOCK_SIZE * 0.25,
                                r,
                                g,
                                b,
                                a
                            );
                        } else if (block == BLOCK_INTS.fire) {
                            var c =
                                FIRE_RGBA[
                                Math.round(
                                    Math.random() * FIRE_RGBA.length
                                ) - 1
                                ] || FIRE_RGBA[0];
                            r = c[0];
                            g = c[1];
                            b = c[2];
                            a = c[3];
                            this.batch.pushRect(
                                X,
                                Y,
                                BLOCK_SIZE,
                                BLOCK_SIZE,
                                r,
                                g,
                                b,
                                a
                            );
                        } else {
                            var c = BLOCK_RGBA[block];
                            r = c[0];
                            g = c[1];
                            b = c[2];
                            a = c[3];

                            // Bake shadow directly into block color
                            if (isShadowProductingBlock(block)) {
                                var lightMultiplier = Math.max(
                                    0,
                                    this.castedLight[i][j]
                                );

                                if (j > HORIZON + 3) {
                                    var distToPlayer =
                                        Math.sqrt(
                                            Math.pow(
                                                PlayerHandler.x / BLOCK_SIZE -
                                                i,
                                                2
                                            ) +
                                            Math.pow(
                                                PlayerHandler.y /
                                                BLOCK_SIZE -
                                                j,
                                                2
                                            )
                                        ) | 0;
                                    if (distToPlayer < 10) {
                                        lightMultiplier = Math.max(
                                            0,
                                            lightMultiplier -
                                            0.8 * (1.0 - distToPlayer / 10)
                                        );
                                    }
                                }

                                lightMultiplier =
                                    Math.round(lightMultiplier * LIGHT_STEPS) /
                                    LIGHT_STEPS;

                                var shadowEffect = Math.min(
                                    0.9,
                                    1.1 *
                                    (depth / LEVEL_HEIGHT) *
                                    lightMultiplier +
                                    this.darkness
                                );

                                r *= 1 - shadowEffect;
                                g *= 1 - shadowEffect;
                                b *= 1 - shadowEffect;
                            }

                            this.batch.pushRect(
                                X,
                                Y,
                                BLOCK_SIZE,
                                BLOCK_SIZE,
                                r,
                                g,
                                b,
                                a
                            );
                        }
                    }

                    // Draw horizon ground decorative dots
                    if (
                        block === false &&
                        j == HORIZON &&
                        GridHandler.list[i][j - 1] === false
                    ) {
                        this.batch.pushRect(X + 1, Y, 2, 2, 0, 0, 0, 0.2);
                        this.batch.pushRect(X + 5, Y, 3, 3, 0, 0, 0, 0.2);
                        this.batch.pushRect(X + 11, Y, 2, 2, 0, 0, 0, 0.2);
                    }
                }

                // Track shadow depth (for all blocks above the visible area too)
                if (isShadowProductingBlock(block)) {
                    if (block == BLOCK_INTS.leaves) {
                        depth += 0.2;
                    } else if (block == BLOCK_INTS.water) {
                        depth += 0.5;
                    } else if (block == BLOCK_INTS.wood) {
                        depth += 0.8;
                    } else {
                        depth += 1;
                    }
                }
            }
        }
    },

    /**
     * Draw the player as a dark gray rectangle.
     */
    drawPlayer() {
        var X = Math.round(
            PlayerHandler.x + this.offsetX - PlayerHandler.width / 2
        );
        var Y = Math.round(
            PlayerHandler.y + this.offsetY - PlayerHandler.height / 2
        );
        this.batch.pushRect(
            X,
            Y,
            PlayerHandler.width,
            PlayerHandler.height,
            0x33 / 255,
            0x33 / 255,
            0x33 / 255,
            1
        );
    },

    /**
     * Draw all zombies as olive-green rectangles.
     */
    drawZombies() {
        for (var i = EnemyHandler.list.length - 1; i >= 0; i--) {
            var obj = EnemyHandler.list[i];
            this.batch.pushRect(
                Math.round(obj.x + this.offsetX - obj.width * 0.5),
                Math.round(obj.y + this.offsetY - obj.height * 0.5),
                obj.width,
                obj.height,
                0x69 / 255,
                0x83 / 255,
                0x62 / 255,
                1
            );
        }
    },

    /**
     * Draw all active shots as dark gray squares.
     */
    drawShots() {
        for (var i = ShotHandler.list.length - 1; i >= 0; i--) {
            var obj = ShotHandler.list[i];
            var dist = ShotHandler.size;
            this.batch.pushRect(
                Math.round(obj.x + this.offsetX - dist / 2),
                Math.round(obj.y + this.offsetY - dist / 2),
                dist,
                dist,
                0x33 / 255,
                0x33 / 255,
                0x33 / 255,
                1
            );
        }
    },

    /**
     * Draw all dust particles as gray squares that shrink as they age.
     */
    drawDust() {
        for (var i = DustHandler.list.length - 1; i >= 0; i--) {
            var obj = DustHandler.list[i];
            var dist = DustHandler.size * (obj.hp / DustHandler.startHp);
            this.batch.pushRect(
                Math.round(obj.x + this.offsetX - dist * 0.5),
                Math.round(obj.y + this.offsetY - dist * 0.5),
                dist,
                dist,
                0x55 / 255,
                0x55 / 255,
                0x55 / 255,
                1
            );
        }
    },

    /**
     * Draw all blood particles as dark red squares that shrink as they age.
     */
    drawBlood() {
        for (var i = BloodHandler.list.length - 1; i >= 0; i--) {
            var obj = BloodHandler.list[i];
            var dist = BloodHandler.size * (obj.hp / BloodHandler.startHp);
            this.batch.pushRect(
                Math.round(obj.x + this.offsetX - dist * 0.5),
                Math.round(obj.y + this.offsetY - dist * 0.5),
                dist,
                dist,
                0xaa / 255,
                0x44 / 255,
                0x44 / 255,
                1
            );
        }
    },

    /**
     * Draw semi-transparent overlays that must appear on top of opaque blocks:
     *   - Grass decoration strips on dirt blocks at the surface
     *   - Water and cloud blocks (semi-transparent)
     *   - Water surface shimmer highlights
     * These are pushed to the batch AFTER the main map blocks so alpha blending
     * composites them correctly on top.
     */
    drawMapOverDraw() {
        for (var i = this.startX; i < this.endX; i++) {
            for (var j = this.startY; j < this.endY; j++) {
                var obj = GridHandler.list[i][j];
                var X = Math.round(i * BLOCK_SIZE + this.offsetX);
                var Y = Math.round(j * BLOCK_SIZE + this.offsetY);

                // Grass decoration on top of dirt
                if (
                    obj == BLOCK_INTS.dirt &&
                    j <= HORIZON &&
                    (GridHandler.list[i][j - 1] === false ||
                        GridHandler.list[i][j - 1] == BLOCK_INTS.cloud)
                ) {
                    this.batch.pushRect(
                        X,
                        Y - 3,
                        BLOCK_SIZE,
                        3,
                        45 / 255,
                        130 / 255,
                        45 / 255,
                        0.75
                    );
                    this.batch.pushRect(
                        X + 1,
                        Y - 5,
                        2,
                        2,
                        45 / 255,
                        130 / 255,
                        45 / 255,
                        0.75
                    );
                    this.batch.pushRect(
                        X + 5,
                        Y - 5,
                        3,
                        2,
                        45 / 255,
                        130 / 255,
                        45 / 255,
                        0.75
                    );
                    this.batch.pushRect(
                        X + 11,
                        Y - 5,
                        2,
                        2,
                        45 / 255,
                        130 / 255,
                        45 / 255,
                        0.75
                    );
                }

                // Water and cloud blocks (semi-transparent, drawn on top)
                if (obj == BLOCK_INTS.water || obj == BLOCK_INTS.cloud) {
                    var c = BLOCK_RGBA[obj];
                    this.batch.pushRect(
                        X,
                        Y,
                        BLOCK_SIZE,
                        BLOCK_SIZE,
                        c[0],
                        c[1],
                        c[2],
                        c[3]
                    );
                }

                // Water surface shimmer
                if (
                    obj == BLOCK_INTS.water &&
                    j <= HORIZON &&
                    (GridHandler.list[i][j - 1] === false ||
                        GridHandler.list[i][j - 1] == BLOCK_INTS.cloud)
                ) {
                    this.batch.pushRect(X, Y, BLOCK_SIZE, 6, 1, 1, 1, 0.2);
                    this.batch.pushRect(X, Y, BLOCK_SIZE / 2, 3, 1, 1, 1, 0.2);
                }
            }
        }
    },

    /**
     * Draw the HUD and targeting overlay on the 2D canvas.
     * This runs AFTER batch.flush() so all WebGL content is already rendered
     * and the 2D overlay draws on top of it.
     * Includes: cursor highlight, HP/kills bar, reload bar, action list,
     * aiming laser, and targeting reticle.
     */
    drawUI() {
        var ctx = this.context;

        if (PlayerHandler.actionObject.count === undefined) {
            ctx.fillStyle = 'rgba(0,0,0,0.2)';
            ctx.fillRect(
                (((ControlHandler.mouseX - this.offsetX) / BLOCK_SIZE) | 0) *
                BLOCK_SIZE +
                this.offsetX,
                (((ControlHandler.mouseY - this.offsetY) / BLOCK_SIZE) | 0) *
                BLOCK_SIZE +
                this.offsetY,
                BLOCK_SIZE,
                BLOCK_SIZE
            );
        }

        // --- Vertical HUD (top-left, no background) ---
        var pad = 10;
        var colX = pad;
        var curY = pad;

        // --- Health bar ---
        var hpBarW = 140;
        var hpBarH = 16;
        var hpRatio = Math.max(
            0,
            Math.min(PlayerHandler.hp / PlayerHandler.startHp, 1)
        );

        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(colX - 1, curY - 1, hpBarW + 2, hpBarH + 2);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(colX, curY, hpBarW, hpBarH);

        var hpFillW = hpBarW * hpRatio;
        if (hpFillW > 0) {
            var hpGrad = ctx.createLinearGradient(colX, 0, colX + hpBarW, 0);
            if (hpRatio > 0.6) {
                hpGrad.addColorStop(0, '#22cc44');
                hpGrad.addColorStop(1, '#44ee66');
            } else if (hpRatio > 0.3) {
                hpGrad.addColorStop(0, '#ccaa22');
                hpGrad.addColorStop(1, '#eecc44');
            } else {
                hpGrad.addColorStop(0, '#cc2222');
                hpGrad.addColorStop(1, '#ee4444');
            }
            ctx.fillStyle = hpGrad;
            ctx.fillRect(colX, curY, hpFillW, hpBarH);
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            ctx.fillRect(colX, curY, hpFillW, hpBarH / 2);
        }

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 11px/1 Arial';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 3;
        ctx.strokeText(
            Math.round(PlayerHandler.hp) + '/' + PlayerHandler.startHp,
            colX + hpBarW / 2,
            curY + hpBarH / 2
        );
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(
            Math.round(PlayerHandler.hp) + '/' + PlayerHandler.startHp,
            colX + hpBarW / 2,
            curY + hpBarH / 2
        );

        curY += hpBarH + 15;

        // --- Kill count (big red digits) ---
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 24px/1 Arial';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 3;
        ctx.strokeText('\u2620 ' + PlayerHandler.kills, colX, curY);
        ctx.fillStyle = '#FF2222';
        ctx.fillText('\u2620 ' + PlayerHandler.kills, colX, curY);

        curY += 30;

        // --- Clock (fake 12-hour time from day cycle) ---
        var dayFraction = this.game.time / this.game.dayLength;
        var clockHours24 = dayFraction * 24;
        var clockHours12 = ((clockHours24 + 11) % 12) + 1;
        var clockMinutes = (clockHours24 % 1) * 60;
        var ampm = clockHours24 < 12 ? 'AM' : 'PM';
        var clockStr =
            (clockHours12 | 0) +
            ':' +
            (clockMinutes < 10 ? '0' : '') +
            (clockMinutes | 0) +
            ' ' +
            ampm;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 15px/1 Helvetica';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 3;
        ctx.strokeText('\u23F0 ' + clockStr, colX, curY);
        ctx.fillStyle = '#EEEEFF';
        ctx.fillText('\u23F0 ' + clockStr, colX, curY);

        curY += 22;

        // --- Stamina / reload bar ---
        var stamBarW = 140;
        var stamBarH = 12;
        var reloadMax = PlayerHandler.actionObject.reload || 60;
        var reloadRatio = 1 - Math.max(0, PlayerHandler.reload) / reloadMax;
        reloadRatio = Math.max(0, Math.min(reloadRatio, 1));

        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(colX - 1, curY - 1, stamBarW + 2, stamBarH + 2);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(colX, curY, stamBarW, stamBarH);

        var stamFillW = stamBarW * reloadRatio;
        if (stamFillW > 0) {
            if (PlayerHandler.reload <= 0) {
                var stamGrad = ctx.createLinearGradient(
                    colX,
                    0,
                    colX + stamBarW,
                    0
                );
                stamGrad.addColorStop(0, '#2288ee');
                stamGrad.addColorStop(1, '#44aaff');
                ctx.fillStyle = stamGrad;
            } else if (reloadRatio > 0.6) {
                ctx.fillStyle = '#44aaff';
            } else if (reloadRatio > 0.3) {
                ctx.fillStyle = '#ccaa22';
            } else {
                ctx.fillStyle = '#cc2222';
            }
            ctx.fillRect(colX, curY, stamFillW, stamBarH);
            ctx.fillStyle = 'rgba(255,255,255,0.15)';
            ctx.fillRect(colX, curY, stamFillW, stamBarH / 2);
        }

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 9px/1 Arial';
        var stamLabel = PlayerHandler.reload <= 0 ? 'LOADED' : 'RELOAD';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 2;
        ctx.strokeText(stamLabel, colX + stamBarW / 2, curY + stamBarH / 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(stamLabel, colX + stamBarW / 2, curY + stamBarH / 2);

        // --- Weapon selector (right side, styled with contrast outlines) ---
        var wpnX = this.canvas.width - pad;
        var wpnY = pad;
        var wpnLineH = 22;
        var wpnPillPad = 6;
        // Store pill rects for click hit-testing
        this.weaponPills = [];
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        PlayerHandler.actions.forEach(
            function (x, i) {
                if (x.requiredKills <= PlayerHandler.kills) {
                    var str = x.name;
                    if (x.type) {
                        str += ' x' + PlayerHandler.inventory[x.type];
                    }
                    var isActive = i == PlayerHandler.action;

                    if (isActive) {
                        // Active weapon pill background
                        ctx.font = 'bold 16px/1 Helvetica';
                        var tw = ctx.measureText(str).width;
                        var pillH = wpnLineH - 2;
                        var pillLeft = wpnX - tw - wpnPillPad * 2;
                        ctx.fillStyle = 'rgba(0,0,0,0.6)';
                        ctx.fillRect(
                            pillLeft,
                            wpnY - 2,
                            tw + wpnPillPad * 2,
                            pillH + 2
                        );
                        // Left accent bar
                        ctx.fillStyle = '#FF8800';
                        ctx.fillRect(pillLeft, wpnY - 2, 3, pillH + 2);
                        // Text with dark outline for contrast
                        ctx.strokeStyle = 'rgba(0,0,0,0.9)';
                        ctx.lineWidth = 3;
                        ctx.strokeText(str, wpnX - wpnPillPad, wpnY);
                        ctx.fillStyle = '#FFCC44';
                        ctx.fillText(str, wpnX - wpnPillPad, wpnY);
                        this.weaponPills.push({
                            action: i,
                            x: pillLeft,
                            y: wpnY - 2,
                            w: tw + wpnPillPad * 2,
                            h: pillH + 2,
                        });
                    } else {
                        ctx.font = '13px/1 Helvetica';
                        var tw2 = ctx.measureText(str).width;
                        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
                        ctx.lineWidth = 2.5;
                        ctx.strokeText(str, wpnX - 6, wpnY + 1);
                        ctx.fillStyle = 'rgba(255,255,255,0.7)';
                        ctx.fillText(str, wpnX - 6, wpnY + 1);
                        this.weaponPills.push({
                            action: i,
                            x: wpnX - 6 - tw2,
                            y: wpnY + 1 - 8,
                            w: tw2 + 12,
                            h: wpnLineH - 2,
                        });
                    }

                    wpnY += wpnLineH;
                }
            }.bind(this)
        );

        if (PlayerHandler.actionObject.count !== undefined) {
            // Draw aiming laser
            ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
            ctx.lineWidth = PlayerHandler.actionObject.count;
            ctx.beginPath();
            ctx.moveTo(
                PlayerHandler.x + this.offsetX,
                PlayerHandler.y + this.offsetY
            );
            var dX = ControlHandler.mouseX - (PlayerHandler.x + this.offsetX),
                dY = ControlHandler.mouseY - (PlayerHandler.y + this.offsetY);
            var magnitude = Math.abs(
                Math.sqrt(Math.pow(dX, 2) + Math.pow(dY, 2))
            );
            dX = dX / magnitude;
            dY = dY / magnitude;
            ctx.lineTo(
                ControlHandler.mouseX - dX * 11,
                ControlHandler.mouseY - dY * 11
            );
            ctx.stroke();

            // Draw targeting reticle
            ctx.strokeStyle = 'gray';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(
                ControlHandler.mouseX,
                ControlHandler.mouseY,
                10,
                0,
                2 * Math.PI
            );
            ctx.moveTo(ControlHandler.mouseX - 5, ControlHandler.mouseY - 5);
            ctx.lineTo(ControlHandler.mouseX - 13, ControlHandler.mouseY - 13);
            ctx.moveTo(ControlHandler.mouseX + 5, ControlHandler.mouseY - 5);
            ctx.lineTo(ControlHandler.mouseX + 13, ControlHandler.mouseY - 13);
            ctx.moveTo(ControlHandler.mouseX - 5, ControlHandler.mouseY + 5);
            ctx.lineTo(ControlHandler.mouseX - 13, ControlHandler.mouseY + 13);
            ctx.moveTo(ControlHandler.mouseX + 5, ControlHandler.mouseY + 5);
            ctx.lineTo(ControlHandler.mouseX + 13, ControlHandler.mouseY + 13);
            ctx.stroke();
        }
    },
};

export default RenderHandler;

/**
 * Draw the game over screen on the 2D overlay canvas.
 * Clears the WebGL canvas to black, then renders title, stats, and
 * restart instructions using the 2D context.
 *
 * @param {object} game - The Game singleton
 */
export function drawGameOverScreen(game) {
    game.state = 'gameOverScreen';
    // Clear both canvases
    game.batch.clear(0, 0, 0, 1);
    game.context.clearRect(0, 0, game.canvas.width, game.canvas.height);
    var hW = game.canvas.width * 0.5;
    var hH = game.canvas.height * 0.5;
    var dark = 'rgba(0,0,0,0.9)';
    var medium = 'rgba(0,0,0,0.5)';
    var light = 'rgba(0,0,0,0.3)';
    drawText(
        game.context,
        'Zombie Sandbox: Rectangle Attack',
        hW,
        hH - 150,
        'normal 80px/1 Shlop',
        'rgba(0, 255, 10, 1)',
        'center'
    );
    drawText(
        game.context,
        'Game Over!',
        hW,
        hH - 70,
        'normal 22px/1 ' + fontFamily,
        dark
    );
    drawText(
        game.context,
        'Kills:' + PlayerHandler.kills,
        hW,
        hH - 30,
        'normal 16px/1 ' + fontFamily,
        medium
    );
    drawText(
        game.context,
        'Click to Restart',
        hW,
        hH + 10,
        'normal 17px/1 ' + fontFamily,
        dark
    );
}

/**
 * Draw the new level alert overlay on the 2D canvas.
 * Shows the current level number and info about the leveling system.
 *
 * @param {object} game - The Game singleton
 */
export function drawNewLevelAlert(game) {
    game.context.fillStyle = 'black';
    game.context.fillRect(5, 15, game.canvas.width / 5, 400);
    var dark = 'rgba(255,255,255,1)';
    drawText(
        game.context,
        'New Level: ' + (PlayerHandler.kills % 50),
        10,
        20,
        'normal 30px/1 Shlop',
        dark,
        'left'
    );
    drawText(
        game.context,
        'You earn a new level every time you make 50 kills.',
        10,
        50,
        'normal 15px/1 ' + fontFamily,
        dark,
        'left'
    );
    drawText(
        game.context,
        'Every few levels, you will gain new weapons and materials.',
        10,
        65,
        'normal 15px/1 ' + fontFamily,
        dark,
        'left'
    );
}

var frame = 0;
var lastFrame = 0;
var toggle = true;
/**
 * Draw the main menu screen on the 2D overlay canvas.
 * Clears the WebGL canvas to black, then draws a sky gradient
 * and title/controls text. Starts the game on mouse click.
 *
 * @param {object} game - The Game singleton
 */
export function drawMenuScreen(game) {
    game.state = 'menuScreen';
    // Clear WebGL canvas to black
    game.batch.clear(0, 0, 0, 1);

    // Draw sky gradient on 2D overlay
    var gradient = game.context.createLinearGradient(
        0,
        0,
        0,
        game.canvas.height
    );
    var depthVal = ((ViewHandler.y / (LEVEL_HEIGHT * BLOCK_SIZE)) * 250) | 0;
    var dist = ((20 + 1) * 75) | 0;
    gradient.addColorStop(
        0,
        'rgb(' +
        (77 + depthVal) +
        ',' +
        (117 + depthVal) +
        ',' +
        (179 + depthVal) +
        ')'
    );
    gradient.addColorStop(
        1,
        'rgb(' +
        (127 + depthVal - dist) +
        ',' +
        (167 + depthVal - dist) +
        ',' +
        (228 + depthVal - dist) +
        ')'
    );

    game.context.fillStyle = gradient;
    game.context.fillRect(0, 0, game.canvas.width, game.canvas.height);
    var hW = game.canvas.width * 0.5;
    var hH = game.canvas.height * 0.5;
    var dark = 'rgba(255,255,255,1)';
    var medium = 'rgba(155,155,155,1)';
    var light = 'rgba(55,55,55,1)';
    drawText(
        game.context,
        'Zombie Sandbox: Rectangle Attack!',
        hW,
        hH - 150,
        'normal 80px/1 Shlop',
        'rgba(0, 255, 10, 1)',
        'center'
    );
    if (lastFrame == frame - 50) {
        toggle = !toggle;
        lastFrame = frame;
    }
    if (toggle)
        drawText(
            game.context,
            'Click to Start',
            hW,
            hH - 70,
            'normal 17px/1 ' + fontFamily,
            dark
        );
    drawText(
        game.context,
        'Use "A" and "D" to move and "Space" to jump. "S" to drop through leaves and "Esc" to pause',
        hW,
        hH - 30,
        'normal 15px/1 ' + fontFamily,
        medium
    );
    drawText(
        game.context,
        'Use scroll wheel or arrow keys to change action and left click to perform action.',
        hW,
        hH - 10,
        'normal 15px/1 ' + fontFamily,
        medium
    );
    drawText(
        game.context,
        'Beware the night! Kill to advance!',
        hW,
        hH + 30,
        'normal 15px/1 Shlop',
        medium
    );

    if (ControlHandler.mouseLeft) {
        game.startGame();
        game.state = 'game';
    }

    frame++;
}

/**
 * Draw the pause screen over the paused game frame.
 * Renders the current game state (so you see the frozen world),
 * then draws a semi-transparent overlay with "PAUSED" title,
 * and an interactive weapon selector + restart button.
 *
 * @param {object} game - The Game singleton
 */
export function drawPauseScreen(game) {
    game.state = 'paused';

    // Render the frozen game frame (map, entities, HUD)
    RenderHandler.enterFrame();

    var ctx = game.context;
    var hW = game.canvas.width * 0.5;
    var hH = game.canvas.height * 0.5;

    // Semi-transparent dark overlay so game is visible but dimmed
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, game.canvas.width, game.canvas.height);

    // "PAUSED" title with contrast outline
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'normal 72px/1 Shlop';
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 4;
    ctx.strokeText('PAUSED', hW, hH - 40);
    ctx.fillStyle = 'rgba(0,255,10,1)';
    ctx.fillText('PAUSED', hW, hH - 40);

    // Subtitle
    ctx.font = 'normal 15px/1 ' + fontFamily;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeText('Press Esc to resume', hW, hH);
    ctx.fillStyle = 'rgba(200,200,200,1)';
    ctx.fillText('Press Esc to resume', hW, hH);

    // --- Restart button ---
    var btnW = 160;
    var btnH = 36;
    var btnX = hW - btnW / 2;
    var btnY = hH + 30;

    // Button hover detection
    var mx = ControlHandler.mouseX;
    var my = ControlHandler.mouseY;
    var btnHover =
        mx >= btnX && mx <= btnX + btnW && my >= btnY && my <= btnY + btnH;

    // Button background
    ctx.fillStyle = btnHover ? 'rgba(200,50,50,0.85)' : 'rgba(140,30,30,0.75)';
    ctx.fillRect(btnX, btnY, btnW, btnH);
    // Button border
    ctx.strokeStyle = 'rgba(255,100,100,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(btnX, btnY, btnW, btnH);
    // Button text
    ctx.font = 'bold 16px/1 Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 2;
    ctx.strokeText('RESTART', btnX + btnW / 2, btnY + btnH / 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('RESTART', btnX + btnW / 2, btnY + btnH / 2);

    // Store restart button rect for click detection
    RenderHandler.restartBtn = { x: btnX, y: btnY, w: btnW, h: btnH };

    // --- Ready button (skip to just before nightfall) ---
    var rdyBtnW = 160;
    var rdyBtnH = 36;
    var rdyBtnX = hW - rdyBtnW / 2;
    var rdyBtnY = btnY + btnH + 12;

    var rdyBtnHover =
        mx >= rdyBtnX && mx <= rdyBtnX + rdyBtnW && my >= rdyBtnY && my <= rdyBtnY + rdyBtnH;

    ctx.fillStyle = rdyBtnHover ? 'rgba(40,80,200,0.85)' : 'rgba(20,50,140,0.75)';
    ctx.fillRect(rdyBtnX, rdyBtnY, rdyBtnW, rdyBtnH);
    ctx.strokeStyle = 'rgba(100,150,255,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(rdyBtnX, rdyBtnY, rdyBtnW, rdyBtnH);
    ctx.font = 'bold 16px/1 Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 2;
    ctx.strokeText('READY', rdyBtnX + rdyBtnW / 2, rdyBtnY + rdyBtnH / 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('READY', rdyBtnX + rdyBtnW / 2, rdyBtnY + rdyBtnH / 2);

    // Handle restart button click
    if (ControlHandler.mouseLeft && btnHover) {
        game.startGame();
        game.state = 'game';
        ControlHandler.mouseLeft = false;
        return;
    }

    // Handle ready button click
    if (ControlHandler.mouseLeft && rdyBtnHover) {
        // Nightfall is when cos(timeAngle) + 0.3 crosses 0 on the evening side.
        // That angle = 2*PI - acos(-0.3). Convert back to game.time units.
        var nightfallTime = Math.floor(
            (2 * Math.PI - Math.acos(-0.3)) * game.dayLength / (2 * Math.PI)
        );
        game.time = nightfallTime - 180; // 3 seconds before nightfall
        game.state = 'game';
        ControlHandler.mouseLeft = false;
        return;
    }

    // Handle weapon pill clicks while paused
    if (ControlHandler.mouseLeft && RenderHandler.weaponPills) {
        for (var p = 0; p < RenderHandler.weaponPills.length; p++) {
            var pill = RenderHandler.weaponPills[p];
            if (
                mx >= pill.x &&
                mx <= pill.x + pill.w &&
                my >= pill.y &&
                my <= pill.y + pill.h
            ) {
                PlayerHandler.action = pill.action;
                PlayerHandler.actionObject = PlayerHandler.actions[pill.action];
                PlayerHandler.reload =
                    PlayerHandler.actions[pill.action].reload;
                break;
            }
        }
        ControlHandler.mouseLeft = false;
    }

    // Re-draw weapon selector on top of the dark overlay so it's clearly visible
    var wpnPad = 10;
    var wpnX = game.canvas.width - wpnPad;
    var wpnY = wpnPad;
    var wpnLineH = 22;
    var wpnPillPad = 6;
    // Update weaponPills positions to match this redraw
    RenderHandler.weaponPills = [];
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    PlayerHandler.actions.forEach(function (x, i) {
        if (x.requiredKills <= PlayerHandler.kills) {
            var str = x.name;
            if (x.type) {
                str += ' x' + PlayerHandler.inventory[x.type];
            }
            var isActive = i == PlayerHandler.action;
            if (isActive) {
                ctx.font = 'bold 16px/1 Helvetica';
                var tw = ctx.measureText(str).width;
                var pillH = wpnLineH - 2;
                var pillLeft = wpnX - tw - wpnPillPad * 2;
                ctx.fillStyle = 'rgba(0,0,0,0.7)';
                ctx.fillRect(
                    pillLeft,
                    wpnY - 2,
                    tw + wpnPillPad * 2,
                    pillH + 2
                );
                ctx.fillStyle = '#FF8800';
                ctx.fillRect(pillLeft, wpnY - 2, 3, pillH + 2);
                ctx.strokeStyle = 'rgba(0,0,0,0.9)';
                ctx.lineWidth = 3;
                ctx.strokeText(str, wpnX - wpnPillPad, wpnY);
                ctx.fillStyle = '#FFCC44';
                ctx.fillText(str, wpnX - wpnPillPad, wpnY);
                RenderHandler.weaponPills.push({
                    action: i,
                    x: pillLeft,
                    y: wpnY - 2,
                    w: tw + wpnPillPad * 2,
                    h: pillH + 2,
                });
            } else {
                ctx.font = '13px/1 Helvetica';
                var tw2 = ctx.measureText(str).width;
                ctx.strokeStyle = 'rgba(0,0,0,0.85)';
                ctx.lineWidth = 3;
                ctx.strokeText(str, wpnX - 6, wpnY + 1);
                ctx.fillStyle = 'rgba(255,255,255,0.85)';
                ctx.fillText(str, wpnX - 6, wpnY + 1);
                RenderHandler.weaponPills.push({
                    action: i,
                    x: wpnX - 6 - tw2,
                    y: wpnY + 1 - 8,
                    w: tw2 + 12,
                    h: wpnLineH - 2,
                });
            }
            wpnY += wpnLineH;
        }
    });

    frame++;
}

/**
 * Draw a text string on a 2D canvas context.
 * Helper used by all screen-drawing functions.
 *
 * @param {CanvasRenderingContext2D} context - The 2D canvas context to draw on
 * @param {string} text - The string to render
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {string} [font] - CSS font string (defaults to 'normal 16px/1 Arial')
 * @param {string} [style] - CSS fill color (defaults to '#000000')
 * @param {string} [align] - Text alignment (defaults to 'center')
 * @param {string} [baseline] - Text baseline (defaults to 'middle')
 */
export function drawText(context, text, x, y, font, style, align, baseline) {
    context.font = typeof font === 'undefined' ? 'normal 16px/1 Arial' : font;
    context.fillStyle = typeof style === 'undefined' ? '#000000' : style;
    context.textAlign = typeof align === 'undefined' ? 'center' : align;
    context.textBaseline =
        typeof baseline === 'undefined' ? 'middle' : baseline;
    context.fillText(text, x, y);
}
