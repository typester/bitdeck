//! Ways by sea over the world of BitCraft, the quickest in its wind. Places are tiles as the game counts them, east and
//! north. The page's worker calls it by `page.rs`.

mod noise;
#[cfg(target_arch = "wasm32")]
mod page;
pub mod wind;

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use wind::{WindLayer, WindModel};

/// World units a tile: along a row, and from one row to the next.
const TILE: (f64, f64) = (17.320508075688775, 15.0);
/// World units a cell of the chart, which is four tiles wide and square in the world.
const CELL: f64 = 4.0 * TILE.0;
/// Seconds a world unit takes beyond the boat's speed: the client sails from node to node of its path, 16.4 units apart, and
/// loses 7 ms at each, however fast the boat is.
const NODES: f64 = 0.007 / 16.4;
/// By how a cell lies to the shore (in the open, within two cells of it, next to it): what a way there costs more.
const WEIGHT: [f64; 3] = [1.0, 1.2, 1.8];
/// Eight neighbours, by the degrees each lies at.
const AROUND: [(i32, i32); 8] = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
/// Tiles a side of a region, and the seconds a boat is held at the border of two, by the game's countdown and the loading.
const REGION: f64 = 2560.0;
const BORDER_S: f64 = 11.0;
/// How far inland a voyage may begin or end, in cells.
const INLAND: i32 = 600;
/// Cells a sea has at the least: less is a pond.
const SEA: usize = 5_000;

/// In world units here, in tiles for whoever calls.
pub type Place = (f64, f64);

#[derive(Clone)]
struct Chart {
    cols: i32,
    rows: i32,
    origin: (i32, i32),
    /// 0 no sea, 1 ocean, 2 open ocean.
    class: Vec<u8>,
    shore: Vec<u8>,
    /// The seas, each cell's by its number; those too small are 0 as the land is.
    sea: Vec<u16>,
    /// Where the steady wind blows to, in whole degrees (`blow`).
    wind: Vec<u16>,
}

impl Chart {
    fn new(cols: i32, rows: i32, origin: (i32, i32), packed: &[u8]) -> Self {
        let size = (cols * rows) as usize;
        let class: Vec<u8> = (0..size).map(|i| packed[i >> 2] >> ((i & 3) * 2) & 3).collect();
        let mut chart = Self { cols, rows, origin, class, shore: vec![0; size], sea: vec![0; size], wind: vec![0; size] };
        chart.mark_shore();
        chart.find_seas();
        chart
    }

    /// Has the wind blow as it does at that moment. It turns by some two degrees in an hour, and by thirty in a day.
    fn blow(&mut self, model: &WindModel, time_ms: u64) {
        for i in 0..self.class.len() {
            if self.class[i] > 0 {
                let (x, y) = self.centre(i as i32 % self.cols, i as i32 / self.cols);
                self.wind[i] = model.steady(x, y, time_ms).to_degrees().round() as u16 % 360;
            }
        }
    }

    fn at(&self, col: i32, row: i32) -> Option<usize> {
        (col >= 0 && row >= 0 && col < self.cols && row < self.rows).then(|| (row * self.cols + col) as usize)
    }

    fn is_sea(&self, col: i32, row: i32) -> bool {
        self.at(col, row).is_some_and(|i| self.class[i] > 0)
    }

    /// The region a cell's middle lies in, as its column and row.
    fn region(&self, col: i32, row: i32) -> (i32, i32) {
        let (x, y) = self.centre(col, row);
        ((x / TILE.0 / REGION) as i32, (y / TILE.1 / REGION) as i32)
    }

    /// The seconds at the border between two cells next to each other, if there is one.
    fn border(&self, from: (i32, i32), to: (i32, i32)) -> f64 {
        if self.region(from.0, from.1) == self.region(to.0, to.1) { 0.0 } else { BORDER_S }
    }

    /// A cell's middle in the world.
    fn centre(&self, col: i32, row: i32) -> Place {
        (((self.origin.0 + col) as f64 + 0.5) * CELL, ((self.origin.1 + row) as f64 + 0.5) * CELL)
    }

    /// Where a place in the world lies among the cells, in cells.
    fn cells(&self, (x, y): Place) -> Place {
        (x / CELL - self.origin.0 as f64, y / CELL - self.origin.1 as f64)
    }

    fn mark_shore(&mut self) {
        for row in 0..self.rows {
            for col in 0..self.cols {
                let i = (row * self.cols + col) as usize;
                if self.class[i] == 0 {
                    continue;
                }
                self.shore[i] = if AROUND.iter().any(|&(c, r)| !self.is_sea(col + c, row + r)) {
                    2
                } else if AROUND.iter().any(|&(c, r)| !self.is_sea(col + 2 * c, row + 2 * r)) {
                    1
                } else {
                    0
                };
            }
        }
    }

    fn find_seas(&mut self) {
        let mut next = 1u16;
        let mut seen = vec![false; self.class.len()];
        for from in 0..self.class.len() {
            if self.class[from] == 0 || seen[from] {
                continue;
            }
            seen[from] = true;
            let mut all = vec![from];
            let mut k = 0;
            while k < all.len() {
                let (col, row) = (all[k] as i32 % self.cols, all[k] as i32 / self.cols);
                k += 1;
                for (c, r) in [(1, 0), (0, 1), (-1, 0), (0, -1)] {
                    if let Some(i) = self.at(col + c, row + r).filter(|&i| self.class[i] > 0 && !seen[i]) {
                        seen[i] = true;
                        all.push(i);
                    }
                }
            }
            if all.len() >= SEA {
                all.iter().for_each(|&i| self.sea[i] = next);
                next += 1;
            }
        }
    }

    /// The cell nearest to a place that will do, and how far off it is in cells.
    fn nearest(&self, place: Place, will_do: impl Fn(usize) -> bool) -> Option<(i32, i32, f64)> {
        let (x, y) = self.cells(place);
        let (col, row) = (x.floor() as i32, y.floor() as i32);
        let mut best: Option<(i32, i32, f64)> = None;
        for ring in 0..=INLAND {
            if best.is_some_and(|b| b.2 + 1.0 < f64::from(ring)) {
                break;
            }
            for r in -ring..=ring {
                let side = r.abs() == ring;
                let mut c = -ring;
                while c <= ring {
                    if self.at(col + c, row + r).is_some_and(&will_do) {
                        let far = (f64::from(col + c) + 0.5 - x).hypot(f64::from(row + r) + 0.5 - y);
                        if best.is_none_or(|b| far < b.2) {
                            best = Some((col + c, row + r, far));
                        }
                    }
                    c += if side || ring == 0 { 1 } else { 2 * ring };
                }
            }
        }
        best
    }
}

/// A boat and its sailor: world units a second on the ocean and in the open, by whole degrees off the wind.
#[derive(Clone)]
pub struct Boat {
    speed: [[f64; 181]; 3],
}

impl Boat {
    /// `wind`: how much the wind moves the boat. `boost`: the character's stat for boats, 1 for none.
    fn new(ocean: f64, open: f64, wind: f64, level: f64, boost: f64, model: &WindModel) -> Self {
        let whole = (0.4 + level / 100.0 * 0.4) * wind;
        let by = |base: f64| std::array::from_fn(|d| base * (boost + whole * model.share(d)));
        // No sea is only touched by a boat just off it.
        Self { speed: [by(ocean), by(ocean), by(open)] }
    }

    fn off(heading: f64, wind: u16) -> usize {
        let d = (heading - f64::from(wind)).rem_euclid(360.0).round() as usize % 360;
        d.min(360 - d)
    }
}

/// One cell on from a cell, in one of the eight directions: where to, and its seconds weighed by the shores.
fn step(chart: &Chart, boat: &Boat, from: usize, k: usize) -> Option<(usize, f64)> {
    let (col, row) = (from as i32 % chart.cols, from as i32 / chart.cols);
    let (c, r) = AROUND[k];
    let to = chart.at(col + c, row + r).filter(|&j| chart.class[j] > 0)?;
    let across = c != 0 && r != 0;
    if across && !(chart.is_sea(col + c, row) && chart.is_sea(col, row + r)) {
        return None;
    }
    let long = if across { CELL * std::f64::consts::SQRT_2 } else { CELL };
    let speed = boat.speed[chart.class[from] as usize][Boat::off(k as f64 * 45.0, chart.wind[from])];
    let shores = (WEIGHT[chart.shore[from] as usize] + WEIGHT[chart.shore[to] as usize]) / 2.0;
    Some((to, long * (1.0 / speed + NODES) * shores + chart.border((col, row), (col + c, row + r))))
}

/// The time to where a voyage goes, weighed by the shores, from every cell with a way there.
struct Field {
    cost: Vec<f32>,
}

impl Field {
    fn new(chart: &Chart, boat: &Boat, ends: &[usize]) -> Self {
        let mut cost = vec![f32::INFINITY; chart.class.len()];
        let mut queue = BinaryHeap::new();
        for &i in ends {
            cost[i] = 0.0;
            queue.push(Reverse((0u32, i as u32)));
        }
        while let Some(Reverse((bits, i))) = queue.pop() {
            let (i, here) = (i as usize, f32::from_bits(bits));
            if here > cost[i] {
                continue;
            }
            let (col, row) = (i as i32 % chart.cols, i as i32 / chart.cols);
            for (k, &(c, r)) in AROUND.iter().enumerate() {
                let Some(j) = chart.at(col + c, row + r).filter(|&j| chart.class[j] > 0) else { continue };
                // The boat comes from the neighbour, the other way.
                let Some((_, seconds)) = step(chart, boat, j, (k + 4) % 8) else { continue };
                let there = (f64::from(here) + seconds) as f32;
                if there < cost[j] {
                    cost[j] = there;
                    queue.push(Reverse((there.to_bits(), j as u32)));
                }
            }
        }
        Self { cost }
    }

    /// The cells from one to an end, each the best next.
    fn down(&self, chart: &Chart, boat: &Boat, from: usize) -> Vec<usize> {
        let mut way = vec![from];
        let mut i = from;
        while self.cost[i] > 0.0 {
            let on = (0..8).filter_map(|k| step(chart, boat, i, k)).filter(|&(j, _)| self.cost[j] < self.cost[i]);
            let Some((j, _)) = on.min_by(|a, b| (a.1 + f64::from(self.cost[a.0])).total_cmp(&(b.1 + f64::from(self.cost[b.0])))) else { break };
            i = j;
            way.push(i);
        }
        way
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Leg {
    pub seconds: f64,
    /// The seconds weighed by the shores; infinite over land.
    pub cost: f64,
}

/// A straight way between two places in the world, cell by cell.
fn leg(chart: &Chart, boat: &Boat, a: Place, b: Place) -> Leg {
    let (from, to) = (chart.cells(a), chart.cells(b));
    let (dx, dy) = (to.0 - from.0, to.1 - from.1);
    let long = dx.hypot(dy);
    let mut out = Leg { seconds: 0.0, cost: 0.0 };
    if long < 1e-9 {
        return out;
    }
    let heading = dy.atan2(dx).to_degrees();
    let (mut col, mut row) = (from.0.floor(), from.1.floor());
    let step = (dx.signum(), dy.signum());
    let edge = |p: f64, cell: f64, d: f64| if d > 0.0 { (cell + 1.0 - p) / d } else if d < 0.0 { (cell - p) / d } else { f64::INFINITY };
    let (mut tx, mut ty) = (edge(from.0, col, dx), edge(from.1, row, dy));
    let (every_x, every_y) = (1.0 / dx.abs(), 1.0 / dy.abs());
    let mut t = 0.0;
    while t < 1.0 {
        let until = tx.min(ty).min(1.0);
        let share = (until - t) * long * CELL;
        let i = chart.at(col as i32, row as i32);
        let class = i.map_or(0, |i| chart.class[i]);
        let speed = boat.speed[class as usize][i.map_or(90, |i| if class > 0 { Boat::off(heading, chart.wind[i]) } else { 90 })];
        let seconds = share * (1.0 / speed + NODES);
        out.seconds += seconds;
        out.cost += if class == 0 { f64::INFINITY } else { seconds * WEIGHT[chart.shore[i.unwrap()] as usize] };
        t = until;
        let was = (col as i32, row as i32);
        if tx <= ty {
            tx += every_x;
            col += step.0;
        } else {
            ty += every_y;
            row += step.1;
        }
        if t < 1.0 {
            let border = chart.border(was, (col as i32, row as i32));
            out.seconds += border;
            out.cost += border;
        }
    }
    out
}

/// The way down the field as straight legs: one more has to save the seconds a turn is worth.
fn straighten(chart: &Chart, boat: &Boat, start: Place, cells: &[usize], turn: f64) -> Vec<Place> {
    let stride = (cells.len() / 400).max(4);
    let mut points = vec![start];
    points.extend((stride..cells.len().saturating_sub(1)).step_by(stride).map(|k| chart.centre(cells[k] as i32 % chart.cols, cells[k] as i32 / chart.cols)));
    if let Some(&end) = cells.last().filter(|_| cells.len() > 1) {
        points.push(chart.centre(end as i32 % chart.cols, end as i32 / chart.cols));
    }
    let n = points.len();
    let mut best = vec![(f64::INFINITY, n); n];
    best[n - 1] = (0.0, n);
    for i in (0..n - 1).rev() {
        let mut blocked = 0;
        for j in i + 1..n {
            let cost = leg(chart, boat, points[i], points[j]).cost;
            // Next to each other they lie on the way itself, whatever a corner says.
            let cost = if cost.is_infinite() && j == i + 1 { 1e6 } else { cost };
            if cost.is_infinite() {
                blocked += 1;
                if blocked > 24 {
                    break;
                }
                continue;
            }
            blocked = 0;
            let all = cost + turn + best[j].0;
            if all < best[i].0 {
                best[i] = (all, j);
            }
        }
    }
    let mut out = vec![points[0]];
    let mut i = 0;
    while i < n - 1 {
        i = best[i].1;
        out.push(points[i]);
    }
    out
}

fn world((e, n): Place) -> Place {
    (e * TILE.0, n * TILE.1)
}

fn tiles((x, y): Place) -> Place {
    (x / TILE.0, y / TILE.1)
}

/// The sea with the wind of a moment.
#[derive(Clone)]
pub struct Sea {
    chart: Chart,
    model: std::sync::Arc<WindModel>,
}

/// A point of a way, with the seconds and the tiles from the one before.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Turn {
    pub e: f64,
    pub n: f64,
    pub seconds: f64,
    pub tiles: f64,
}

/// The ways to a place from everywhere, for one boat in one wind.
pub struct Ways {
    field: Field,
    /// Tiles from the place to the sea.
    pub landing: f64,
}

impl Sea {
    /// The chart's cells, two bits each, row by row from the south, `corner` the first one's column and row.
    pub fn new(cols: i32, rows: i32, corner: (i32, i32), packed: &[u8], layers: &[WindLayer]) -> Self {
        Self { chart: Chart::new(cols, rows, corner, packed), model: std::sync::Arc::new(WindModel::new(layers)) }
    }

    /// Has the wind blow as at a moment, in milliseconds since 1970: wanted before any way, and again once hours have passed.
    pub fn blow(&mut self, time_ms: u64) {
        self.chart.blow(&self.model, time_ms);
    }

    /// A boat of so many world units a second on the ocean and in the open, moved so much by the wind, with its sailor's
    /// level and their stat for boats (1 for none).
    pub fn boat(&self, ocean: f64, open: f64, wind: f64, level: f64, boost: f64) -> Boat {
        Boat::new(ocean, open, wind, level, boost, &self.model)
    }

    /// The ways to a place, on land by the sea nearest to it. None where there is no sea near.
    pub fn ways_to(&self, boat: &Boat, to: Place) -> Option<Ways> {
        let chart = &self.chart;
        let place = world(to);
        let (col, row, far) = chart.nearest(place, |i| chart.sea[i] > 0)?;
        let at = |c: i32, r: i32| chart.at(col + c, row + r);
        let sea = chart.sea[at(0, 0)?];
        let (x, y) = chart.cells(place);
        // On land any landing about as near will do.
        let near = if far < 1.0 { far } else { far + 4.0 };
        let ends: Vec<usize> = (-10..=10)
            .flat_map(|r| (-10..=10).map(move |c| (c, r)))
            .filter(|&(c, r)| (f64::from(col + c) + 0.5 - x).hypot(f64::from(row + r) + 0.5 - y) <= near)
            .filter_map(|(c, r)| at(c, r))
            .filter(|&i| chart.sea[i] == sea)
            .collect();
        Some(Ways { field: Field::new(chart, boat, &ends), landing: if far < 1.0 { 0.0 } else { far * CELL / TILE.0 } })
    }

    /// The way from a place, the first point where it puts to sea: found for the boat the ways are for, `by`, and told as
    /// `boat` sails it. `turn`: the seconds one more turn has to save.
    pub fn way(&self, ways: &Ways, by: &Boat, boat: &Boat, from: Place, turn: f64) -> Vec<Turn> {
        let chart = &self.chart;
        let place = world(from);
        let Some((col, row, far)) = chart.nearest(place, |i| ways.field.cost[i].is_finite()) else { return Vec::new() };
        let start = if far < 1.0 { place } else { chart.centre(col, row) };
        let cells = ways.field.down(chart, by, chart.at(col, row).unwrap());
        let mut last = start;
        straighten(chart, by, start, &cells, turn)
            .into_iter()
            .map(|p| {
                let seconds = leg(chart, boat, last, p).seconds;
                let ((e, n), tiles) = (tiles(p), (p.0 - last.0).hypot(p.1 - last.1) / TILE.0);
                last = p;
                Turn { e, n, seconds, tiles }
            })
            .collect()
    }

    /// Straight from one place to another.
    pub fn straight(&self, boat: &Boat, from: Place, to: Place) -> Leg {
        leg(&self.chart, boat, world(from), world(to))
    }

    /// Where the wind blows to at a place, its gusts aside: degrees from east toward north.
    pub fn wind(&self, place: Place, time_ms: u64) -> f64 {
        let (x, y) = world(place);
        f64::from(self.model.steady(x, y, time_ms).to_degrees())
    }

    /// What water a place is on: 0 none, 1 ocean, 2 open ocean.
    pub fn water(&self, place: Place) -> u8 {
        let (x, y) = self.chart.cells(world(place));
        self.chart.at(x.floor() as i32, y.floor() as i32).map_or(0, |i| self.chart.class[i])
    }

    /// Takes the cells about a place for land from now on: `around` of them to each side.
    pub fn block(&mut self, place: Place, around: i32) {
        let (x, y) = self.chart.cells(world(place));
        for r in -around..=around {
            for c in -around..=around {
                if let Some(i) = self.chart.at(x.floor() as i32 + c, y.floor() as i32 + r) {
                    self.chart.class[i] = 0;
                }
            }
        }
        self.chart.mark_shore();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wind::LAYERS;

    /// Open ocean with the land drawn: `#` land, `.` ocean by a coast, the rest open. Each character is ten cells a side.
    const DRAWN: [&str; 9] = [
        "############",
        "#          #",
        "#   ####   #",
        "#   #  #   #",
        "#   #      #",
        "#   #  #   #",
        "#   ####   #",
        "#      ....#",
        "############",
    ];

    fn sea() -> (Chart, WindModel) {
        let (cols, rows) = (DRAWN[0].len() as i32 * 10, DRAWN.len() as i32 * 10);
        let mut packed = vec![0u8; ((cols * rows + 3) / 4) as usize];
        for row in 0..rows {
            for col in 0..cols {
                // Drawn from the north down, kept from the south up.
                let class = match DRAWN[((rows - 1 - row) / 10) as usize].as_bytes()[(col / 10) as usize] {
                    b'#' => 0,
                    b'.' => 1,
                    _ => 2,
                };
                let i = (row * cols + col) as usize;
                packed[i >> 2] |= class << ((i & 3) * 2);
            }
        }
        let model = WindModel::new(&LAYERS);
        let mut chart = Chart::new(cols, rows, (900, 900), &packed);
        chart.blow(&model, 1_797_737_000_000);
        (chart, model)
    }

    fn clipper(model: &WindModel) -> Boat {
        Boat::new(23.0, 26.0, 1.0, 50.0, 1.0, model)
    }

    /// A way between two cells: its points, its seconds, and those of going down the field cell by cell.
    fn way(chart: &Chart, boat: &Boat, from: (i32, i32), to: (i32, i32)) -> (Vec<Place>, f64, f64) {
        let (start, end) = (chart.at(from.0, from.1).unwrap(), chart.at(to.0, to.1).unwrap());
        let field = Field::new(chart, boat, &[end]);
        let cells = field.down(chart, boat, start);
        assert_eq!(cells.last(), Some(&end));
        let points = straighten(chart, boat, chart.centre(from.0, from.1), &cells, 20.0);
        let seconds = points.windows(2).map(|w| leg(chart, boat, w[0], w[1]).cost).sum();
        (points, seconds, f64::from(field.cost[start]))
    }

    #[test]
    fn a_way_crosses_no_land_and_is_no_slower_than_cell_by_cell() {
        let (chart, model) = sea();
        let boat = clipper(&model);
        for (from, to) in [((15, 45), (105, 45)), ((55, 45), (15, 75)), ((15, 15), (105, 75)), ((105, 15), (55, 55))] {
            let (points, seconds, by_cells) = way(&chart, &boat, from, to);
            for w in points.windows(2) {
                assert!(leg(&chart, &boat, w[0], w[1]).cost.is_finite(), "{from:?} to {to:?}: land on {w:?}");
            }
            // A turn is worth 20 seconds, so that fewer of them may take so much longer.
            assert!(seconds <= by_cells + 20.0 * points.len() as f64, "{from:?} to {to:?}: {seconds:.0} s against {by_cells:.0}");
            assert!(points.len() < 9, "{from:?} to {to:?}: {} points", points.len());
        }
    }

    #[test]
    fn the_wind_and_the_water_make_the_speed() {
        let (chart, model) = sea();
        let boat = clipper(&model);
        // The whole bonus at level 50 is 0.6: with the wind behind nearly all of it, into it hardly any.
        assert!(boat.speed[2][0] > 26.0 * 1.57 && boat.speed[2][180] < 26.0 * 1.03);
        assert!((boat.speed[1][90] / boat.speed[2][90] - 23.0 / 26.0).abs() < 1e-9);
        let far = leg(&chart, &boat, chart.centre(15, 75), chart.centre(105, 75));
        let long = 90.0 * CELL;
        assert!(far.seconds > long / 42.0 && far.seconds < long / 26.0, "{}", far.seconds);
        let calm = Boat::new(23.0, 26.0, 0.0, 50.0, 1.05, &model);
        assert!((leg(&chart, &calm, chart.centre(15, 75), chart.centre(105, 75)).seconds - long * (1.0 / 27.3 + NODES)).abs() < 0.1);
    }

    #[test]
    fn a_straight_leg_is_the_sum_of_its_parts() {
        let (chart, model) = sea();
        let boat = clipper(&model);
        let (a, b) = (chart.centre(13, 12), chart.centre(93, 21));
        let mid = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
        let whole = leg(&chart, &boat, a, b).seconds;
        assert!((leg(&chart, &boat, a, mid).seconds + leg(&chart, &boat, mid, b).seconds - whole).abs() < 1e-6);
        assert!(leg(&chart, &boat, chart.centre(15, 45), chart.centre(105, 45)).cost.is_infinite());
        assert_eq!(leg(&chart, &boat, a, a).seconds, 0.0);
    }

    #[test]
    fn the_wind_is_the_moments() {
        let (mut chart, model) = sea();
        let before = chart.wind.clone();
        let turned = |chart: &Chart| {
            let all: Vec<i32> = (0..before.len()).filter(|&i| chart.class[i] > 0).map(|i| (i32::from(chart.wind[i]) - i32::from(before[i]) + 540).rem_euclid(360) - 180).map(i32::abs).collect();
            all.iter().sum::<i32>() / all.len() as i32
        };
        chart.blow(&model, 1_797_737_000_000 + 3_600_000);
        assert!(turned(&chart) <= 3, "{} degrees in an hour", turned(&chart));
        chart.blow(&model, 1_797_737_000_000 + 90 * 86_400_000);
        assert!(turned(&chart) > 20, "{} degrees in three months", turned(&chart));
    }

    /// The same sea lying across the border of two regions, which its left half is in one of.
    fn two_regions() -> (Sea, Boat) {
        let (chart, model) = sea();
        let mut sea = Sea { chart: Chart { origin: (640 - 60, 900), ..chart }, model: std::sync::Arc::new(model) };
        sea.blow(1_797_737_000_000);
        let boat = sea.boat(23.0, 26.0, 1.0, 50.0, 1.0);
        (sea, boat)
    }

    #[test]
    fn a_border_takes_its_time_and_is_crossed_once() {
        let (sea, boat) = two_regions();
        let at = |col, row| tiles(sea.chart.centre(col, row));
        let across = sea.straight(&boat, at(50, 75), at(70, 75)).seconds;
        let halves = sea.straight(&boat, at(50, 75), at(59, 75)).seconds + sea.straight(&boat, at(60, 75), at(70, 75)).seconds;
        assert!((10.0..14.0).contains(&(across - halves)), "{across} against {halves}");
        let ways = sea.ways_to(&boat, at(105, 75)).unwrap();
        let way = sea.way(&ways, &boat, &boat, at(15, 15), 0.0);
        let crossed = way.windows(2).filter(|w| (w[0].e < 2560.0) != (w[1].e < 2560.0)).count();
        assert_eq!(crossed, 1);
        let told: f64 = way.iter().map(|t| t.seconds).sum();
        assert!((told - f64::from(ways.field.cost[sea.chart.at(15, 15).unwrap()])).abs() < told * 0.25);
    }

    #[test]
    fn a_way_begins_and_ends_at_sea() {
        let (sea, boat) = two_regions();
        let at = |col, row| tiles(sea.chart.centre(col, row));
        // From the block of land in the middle to the land in the corner.
        let ways = sea.ways_to(&boat, at(3, 85)).unwrap();
        assert!(ways.landing > 4.0);
        let way = sea.way(&ways, &boat, &boat, at(43, 45), 20.0);
        for end in [way[0], way[way.len() - 1]] {
            assert!(sea.water((end.e, end.n)) > 0, "{end:?}");
        }
        assert_eq!((way[0].seconds, way[0].tiles), (0.0, 0.0));
        assert_eq!(sea.water(at(43, 45)), 0);
    }

    #[test]
    fn what_is_blocked_is_gone_round() {
        let (sea, boat) = two_regions();
        let at = |col, row| tiles(sea.chart.centre(col, row));
        let (from, to) = (at(15, 75), at(105, 75));
        let way = |sea: &Sea| sea.way(&sea.ways_to(&boat, to).unwrap(), &boat, &boat, from, 0.0);
        let free = way(&sea);
        let half = free[free.len() / 2];
        let mut shut = sea.clone();
        shut.block((half.e, half.n), 1);
        assert_eq!((sea.water((half.e, half.n)) > 0, shut.water((half.e, half.n))), (true, 0));
        let round = way(&shut);
        assert!(round.windows(2).all(|w| shut.straight(&boat, (w[0].e, w[0].n), (w[1].e, w[1].n)).cost.is_finite()));
        assert_ne!(free, round);
    }

    #[test]
    fn a_pond_is_no_sea() {
        let (chart, _) = sea();
        // Less than `SEA` cells in all, as this little sea has 5,300 with its bay; the bay alone would be one.
        let seas: std::collections::BTreeSet<u16> = chart.sea.iter().copied().collect();
        assert_eq!(seas.into_iter().collect::<Vec<_>>(), [0, 1]);
        assert!(chart.nearest(chart.centre(45, 45), |i| chart.sea[i] > 0).is_some_and(|(_, _, far)| far > 1.0));
    }
}
