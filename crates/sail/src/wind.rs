//! The game's wind (wind_system.rs and deployable_move.rs in clockworklabs/BitCraftPublic, Apache-2.0): a direction over
//! the map, from OpenSimplex noise with a fixed seed. But for its gusts it hardly turns during a voyage: some two degrees
//! in an hour, thirty in a day.

use std::f32::consts::PI;
use std::sync::OnceLock;

use crate::noise::OpenSimplex;

// The server's (wind_system.rs), which must match the client's.
const SEED: i64 = 1596423;
const LOOP_RADIUS: f64 = 100_000.0;
const NOISE_MUL: f32 = 10.0;
const TIMESTAMP_OFFSET: u64 = 1_750_000_000_000;
// deployable_move.rs: the whole bonus within this of the wind, half of it within this.
const FULL_BONUS: f32 = PI / 3.0;
const PARTIAL_BONUS: f32 = PI * 2.0 / 3.0;
/// A layer whose point in the noise's time dimensions moves this far or more in `GUST_SPAN_S` turns
/// the wind within seconds (a gust): the server takes time round a circle of `LOOP_RADIUS` and does
/// not scale it. The others hardly turn during a voyage.
const GUST_MOVE: f64 = 0.05;
const GUST_SPAN_S: f64 = 6.0 * 3600.0;
/// The gusts' spread is sampled at these world positions, far from one another, `GUST_SAMPLES` times each, `GUST_STEP`
/// noise units apart.
const GUST_PLACES: [(f64, f64); 4] = [
    (65835.247, 69615.0),
    (159262.062, 103560.0),
    (111111.053, 68895.0),
    (17320.507, 15000.0),
];
const GUST_SAMPLES: u64 = 5000;
const GUST_STEP: f64 = 0.3;

/// One of `wind_params_desc`'s layers.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindLayer {
    pub scale: f64,
    pub weight: f64,
    pub cycle_sec: u64,
}

/// The layers, as `wind_params_desc` had them on 2026-12-19.
pub const LAYERS: [WindLayer; 3] = [
    WindLayer {
        scale: 8e-05,
        weight: 0.029999999329447746,
        cycle_sec: 3_732_470,
    },
    WindLayer {
        scale: 1.5e-05,
        weight: 0.75,
        cycle_sec: 2_239_487_994_240,
    },
    WindLayer {
        scale: 2e-05,
        weight: 1.0,
        cycle_sec: 2_239_487_994_240,
    },
];

fn noise() -> &'static OpenSimplex {
    static NOISE: OnceLock<OpenSimplex> = OnceLock::new();
    NOISE.get_or_init(|| OpenSimplex::from_seed(SEED))
}

/// The layers' weighted sum of noise at a world position and time, as the server sums it.
fn noise_sum(layers: &[WindLayer], x: f64, y: f64, time_ms: u64) -> f64 {
    let time_ms = time_ms.saturating_sub(TIMESTAMP_OFFSET);
    let mut sum = 0.0;
    for layer in layers.iter().filter(|l| l.cycle_sec > 0) {
        let phase = time_ms as f64 / layer.cycle_sec as f64 / 1000.0 * 2.0 * std::f64::consts::PI;
        let (z, w) = (phase.sin() * LOOP_RADIUS, phase.cos() * LOOP_RADIUS);
        sum += noise().evaluate4(x * layer.scale, y * layer.scale, z, w) * layer.weight;
    }
    sum
}

fn weight(layers: &[WindLayer]) -> f64 {
    layers
        .iter()
        .filter(|l| l.cycle_sec > 0)
        .map(|l| l.weight)
        .sum()
}

/// A sum of noise over the weights as a direction, the server's end of it in f32.
fn as_direction(sum: f64, div: f64) -> f32 {
    if div == 0.0 {
        return 0.0;
    }
    let val = (sum / div) as f32 + 1.0;
    (val * NOISE_MUL * PI * 2.0) % (PI * 2.0)
}

/// Where the wind blows at a world position at that moment, in radians from 0 to 2π (east 0, north
/// π/2): the server's `sample_wind_vec2`, its sums in f64 and its end in f32 as there. The tests'
/// reference: ways are reckoned with `WindModel`.
#[cfg(test)]
fn direction(layers: &[WindLayer], x: f64, y: f64, time_ms: u64) -> f32 {
    as_direction(noise_sum(layers, x, y, time_ms), weight(layers))
}

/// An angle into -π to π.
fn wrap(angle: f32) -> f32 {
    let a = angle % (PI * 2.0);
    if a > PI {
        a - PI * 2.0
    } else if a < -PI {
        a + PI * 2.0
    } else {
        a
    }
}

/// Noise units a second a layer's point moves round its circle in time.
fn moves(layer: &WindLayer) -> f64 {
    if layer.cycle_sec == 0 {
        return 0.0;
    }
    LOOP_RADIUS * 2.0 * std::f64::consts::PI / layer.cycle_sec as f64
}

/// The wind as a way is reckoned with: where the steady layers point, and how the gusts spread it
/// (the direction at a moment being the steady one plus the gusts').
pub struct WindModel {
    steady: Vec<WindLayer>,
    gusts: Vec<WindLayer>,
    div: f64,
    /// By whole degrees between a heading and the steady wind, 0 to 180: the share of the gusts'
    /// spread that leaves the heading within 60 degrees of the wind (the whole bonus), and within
    /// 60 to 120 (half of it).
    full: [f32; 181],
    half: [f32; 181],
}

impl WindModel {
    pub fn new(layers: &[WindLayer]) -> Self {
        let div = weight(layers);
        let (gusts, steady) = layers
            .iter()
            .copied()
            .filter(|l| l.cycle_sec > 0)
            .partition(|l| moves(l) * GUST_SPAN_S >= GUST_MOVE);
        let mut model = Self {
            steady,
            gusts,
            div,
            full: [0.0; 181],
            half: [0.0; 181],
        };
        model.spread();
        model
    }

    /// Where the steady layers point: their sum over every layer's weight, so that this and `gust`
    /// add up to `direction`.
    pub fn steady(&self, x: f64, y: f64, time_ms: u64) -> f32 {
        as_direction(noise_sum(&self.steady, x, y, time_ms), self.div)
    }

    /// What the gusts turn the wind by at that place and moment, in radians.
    pub fn gust(&self, x: f64, y: f64, time_ms: u64) -> f32 {
        if self.div == 0.0 {
            return 0.0;
        }
        (noise_sum(&self.gusts, x, y, time_ms) / self.div) as f32 * NOISE_MUL * PI * 2.0
    }

    fn spread(&mut self) {
        let fastest = self.gusts.iter().map(moves).fold(0.0, f64::max);
        let mut offsets = vec![0.0f32];
        if fastest > 0.0 {
            let step_ms = ((GUST_STEP / fastest * 1000.0) as u64).max(1);
            offsets.clear();
            for &(x, y) in &GUST_PLACES {
                for k in 0..GUST_SAMPLES {
                    let g = self.gust(x, y, TIMESTAMP_OFFSET + k * step_ms);
                    offsets.extend([g, -g]);
                }
            }
        }
        let n = offsets.len() as f32;
        for d in 0..=180 {
            let delta = (d as f32).to_radians();
            let (mut full, mut half) = (0u32, 0u32);
            for &g in &offsets {
                let a = wrap(delta - g).abs();
                if a < FULL_BONUS {
                    full += 1;
                } else if a < PARTIAL_BONUS {
                    half += 1;
                }
            }
            self.full[d] = full as f32 / n;
            self.half[d] = half as f32 / n;
        }
    }

    /// How much of a boat's whole bonus it has on average, by whole degrees off the steady wind.
    pub fn share(&self, degrees: usize) -> f64 {
        f64::from(self.full[degrees]) + 0.5 * f64::from(self.half[degrees])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Values from BitCraftPublic's own open_simplex_noise.rs and wind_system.rs, run with the layers above.
    #[test]
    fn the_noise_is_the_servers() {
        let n = noise();
        assert!(n.evaluate4(0.0, 0.0, 0.0, 0.0).abs() < 1e-15);
        assert!((n.evaluate4(1.25, -3.5, 7.0, 0.5) - 0.21362734522873136).abs() < 1e-15);
        assert!((n.evaluate4(0.5521, 0.4137, -57234.1, 82001.7) - 0.05296815968594272).abs() < 1e-15);
    }

    #[test]
    fn the_wind_is_the_servers() {
        for (x, y, time, want) in [
            (159262.062321, 103560.0, 1_797_700_000_000, 1.832338810),
            (159262.062321, 103560.0, 1_800_000_000_000, 0.509137630),
            (65835.247295, 69615.0, 1_797_700_000_000, 5.845070839),
            (65835.247295, 69615.0, 1_800_000_000_000, 2.512607098),
            (111111.052723, 68895.0, 1_797_700_000_000, 5.861908436),
            (17320.507050, 15000.0, 1_800_000_000_000, 6.063706398),
        ] {
            let got = f64::from(direction(&LAYERS, x, y, time));
            assert!((got - want).abs() < 1e-4, "{x},{y} at {time}: {got} against {want}");
        }
    }

    const PLACES: [(f64, f64); 3] = [(65835.247295, 69615.0), (159262.062321, 103560.0), (17320.507050, 15000.0)];
    const NOW: u64 = 1_797_737_000_000;

    #[test]
    fn the_gusts_are_the_layer_that_moves() {
        let model = WindModel::new(&LAYERS);
        assert_eq!((model.gusts.len(), model.steady.len()), (1, 2));
        // A tenth of a noise unit a second: a gust turns the wind within seconds.
        assert!((moves(&model.gusts[0]) - 0.168).abs() < 0.001);
    }

    #[test]
    fn the_steady_wind_and_the_gusts_add_up_to_the_servers() {
        let model = WindModel::new(&LAYERS);
        for (x, y) in PLACES {
            for t in [NOW, NOW + 7_000, NOW + 3_600_000, 1_800_000_000_000] {
                let whole = direction(&LAYERS, x, y, t);
                let parts = model.steady(x, y, t) + model.gust(x, y, t);
                assert!(wrap(parts - whole).abs() < 1e-3, "{x},{y} at {t}: {parts} against {whole}");
            }
        }
    }

    #[test]
    fn the_averaged_share_is_an_hour_of_the_real_one() {
        let model = WindModel::new(&LAYERS);
        let (x, y) = PLACES[0];
        let steady = model.steady(x, y, NOW);
        for d in [0usize, 50, 90, 140] {
            let heading = steady + (d as f32).to_radians();
            let real: f64 = (0..3600u64)
                .map(|s| match wrap(heading - direction(&LAYERS, x, y, NOW + s * 1000)).abs() {
                    a if a < FULL_BONUS => 1.0,
                    a if a < PARTIAL_BONUS => 0.5,
                    _ => 0.0,
                })
                .sum::<f64>()
                / 3600.0;
            assert!((real - model.share(d)).abs() < 0.02, "{d} degrees: an hour gave {real:.4}, the model {:.4}", model.share(d));
        }
        // No gusts: the server's steps as they are.
        let calm = WindModel::new(&LAYERS[1..]);
        assert_eq!([59, 60, 119, 120].map(|d| calm.share(d)), [1.0, 0.5, 0.5, 0.0]);
    }
}
