/**
 * Parametric isometric technical drawing engine (inspired by Ahanshahr's shapes.js).
 *
 * Turns real dimensions into cross-section polygons (+ optional hole), extrudes them
 * with back-face culling, far-to-near sorting, directional grayscale shading, extension lines,
 * solid arrowheads, auto-fitted viewBox, and active dimension dimming/highlighting with live values.
 *
 * API (window.PGCOShapes / module.exports):
 *   check(id, params) -> Persian error string | null
 *   draw(id, params, opts) -> SVG string
 *   opts: { act: {key:true}, L: metres, showL: bool, fmt: fn(number)->string, label: string, units: {key:'mm'|'cm'} }
 */
(function (root, factory) {
	'use strict';
	if (typeof module === 'object' && module.exports) {
		module.exports = factory();
	} else {
		root.PGCOShapes = factory();
	}
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	function rect(w, h, o) {
		o = o || 0;
		return [[o, o], [o + w, o], [o + w, o + h], [o, o + h]];
	}

	function circ(r, o) {
		o = o || 0;
		var out = [];
		for (var i = 0; i < 40; i++) {
			out.push([o + r + r * Math.cos(i * Math.PI / 20), o + r + r * Math.sin(i * Math.PI / 20)]);
		}
		return out;
	}

	var BAD_ALL = 'همه‌ی ابعاد نقشه باید بزرگ‌تر از صفر باشند.';
	var BAD_FIT = 'ابعاد با هم سازگار نیستند (ضخامت از حد مجاز بیشتر است).';

	var REG = {
		pipe: {
			keys: ['d', 't'],
			fit: function (p) { return p.t < p.d / 2; },
			geo: function (p) {
				var r = p.d / 2 - p.t;
				return {
					P: circ(p.d / 2),
					H: circ(r, p.d / 2 - r),
					dims: {
						h: [['d', [0, p.d / 2], [p.d, p.d / 2]]],
						v: [],
						ld: [['t', [p.t / 2, p.d / 2], [-34, -34]]]
					}
				};
			}
		},
		fence_post: {
			keys: ['d', 't'],
			fit: function (p) { return p.t < p.d / 2; },
			geo: function (p) {
				var r = p.d / 2 - p.t;
				return {
					P: circ(p.d / 2),
					H: circ(r, p.d / 2 - r),
					dims: {
						h: [['d', [0, p.d / 2], [p.d, p.d / 2]]],
						v: [],
						ld: [['t', [p.t / 2, p.d / 2], [-34, -34]]]
					}
				};
			}
		},
		box: {
			keys: ['a', 'b', 't'],
			fit: function (p) { return p.t < Math.min(p.a, p.b) / 2; },
			geo: function (p) {
				return {
					P: rect(p.a, p.b),
					H: rect(p.a - 2 * p.t, p.b - 2 * p.t, p.t),
					dims: {
						h: [['a', [0, p.b], [p.a, p.b]]],
						v: [['b', [0, 0], [0, p.b]]],
						ld: [['t', [p.a * 0.3, p.t / 2], [-26, -30]]]
					}
				};
			}
		},
		angle: {
			keys: ['a', 'b', 't'],
			fit: function (p) { return p.t < Math.min(p.a, p.b); },
			geo: function (p) {
				return {
					P: [[0, 0], [p.t, 0], [p.t, p.a - p.t], [p.b, p.a - p.t], [p.b, p.a], [0, p.a]],
					H: null,
					dims: {
						h: [['b', [0, p.a], [p.b, p.a]]],
						v: [['a', [0, 0], [0, p.a]]],
						ld: [['t', [p.t / 2, p.t], [-26, -30]]]
					}
				};
			}
		},
		cable_tray: {
			keys: ['w', 'h', 't'],
			fit: function (p) { return p.t < Math.min(p.w * 10, p.h * 10) / 2; },
			geo: function (p) {
				var W = p.w * 10;
				var H = p.h * 10;
				var T = Math.max(p.t, H * 0.08); // visual floor so thin sheet stays crisp
				var lip = Math.min(W * 0.08, H * 0.3);
				return {
					P: [
						[0, 0], [lip, 0], [lip, T], [T, T],
						[T, H - T], [W - T, H - T], [W - T, T], [W - lip, T],
						[W - lip, 0], [W, 0], [W, H], [0, H]
					],
					H: null,
					dims: {
						h: [['w', [0, H], [W, H]]],
						v: [['h', [0, 0], [0, H]]],
						ld: [['t', [T / 2, H * 0.4], [-28, -28]]]
					}
				};
			}
		},
		cable_ladder: {
			keys: ['w', 'h', 't'],
			fit: function (p) { return p.t < Math.min(p.w * 10, p.h * 10) / 2; },
			geo: function (p) {
				var W = p.w * 10;
				var H = p.h * 10;
				var T = Math.max(p.t, H * 0.12);
				var lip = Math.min(W * 0.08, H * 0.35);
				return {
					// Left C-rail cross-section + extra flag for right rail & rungs rendered in draw()
					P: [[0, 0], [lip, 0], [lip, T], [T, T], [T, H - T], [lip, H - T], [lip, H], [0, H]],
					P2: [[W - lip, 0], [W, 0], [W, H], [W - lip, H], [W - lip, H - T], [W - T, H - T], [W - T, T], [W - lip, T]],
					H: null,
					ladderW: W,
					ladderH: H,
					ladderT: T,
					dims: {
						h: [['w', [0, H], [W, H]]],
						v: [['h', [0, 0], [0, H]]],
						ld: [['t', [T / 2, H * 0.4], [-28, -28]]]
					}
				};
			}
		}
	};

	function check(id, p) {
		var def = REG[id];
		if (!def) { return 'شکل نقشه نامعتبر است.'; }
		for (var i = 0; i < def.keys.length; i++) {
			var v = p ? p[def.keys[i]] : undefined;
			if (typeof v !== 'number' || !isFinite(v) || v <= 0) {
				return BAD_ALL;
			}
		}
		return def.fit(p) ? null : BAD_FIT;
	}

	// Isometric extrusion direction (px) and perpendicular.
	var D0 = [96, -54];
	var DL = Math.hypot(D0[0], D0[1]);
	var DU = [D0[0] / DL, D0[1] / DL];
	var PP = [-DU[1], DU[0]];

	function add(a, b, m) {
		m = m === undefined ? 1 : m;
		return [a[0] + b[0] * m, a[1] + b[1] * m];
	}
	function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }
	function pt(p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }
	function pathStr(a) { return 'M' + a.map(pt).join('L') + 'Z'; }
	function span(a) { return [Math.min.apply(null, a), Math.max.apply(null, a)]; }

	function extrudePoly(poly, D) {
		var area = poly.reduce(function (s, a, i) {
			var b = poly[(i + 1) % poly.length];
			return s + a[0] * b[1] - b[0] * a[1];
		}, 0);
		var faces = poly.map(function (a, i) {
			var b = poly[(i + 1) % poly.length];
			var e = [b[0] - a[0], b[1] - a[1]];
			var l = Math.hypot(e[0], e[1]) || 1;
			return { a: a, b: b, n: area > 0 ? [e[1] / l, -e[0] / l] : [-e[1] / l, e[0] / l] };
		}).filter(function (f) {
			return dot(f.n, D) > 1e-6;
		}).sort(function (x, y) {
			return dot([x.a[0] + x.b[0], x.a[1] + x.b[1]], D) - dot([y.a[0] + y.b[0], y.a[1] + y.b[1]], D);
		});
		return faces.map(function (f) {
			var u = Math.max(0, -f.n[1]);
			var r = Math.max(0, f.n[0]);
			var gr = Math.round(173 + 67 * u / (u + r + 1e-9));
			return '<path d="' + pathStr([f.a, f.b, add(f.b, D), add(f.a, D)]) + '" fill="rgb(' + gr + ',' + gr + ',' + gr + ')" stroke="#404040" stroke-width="1" stroke-linejoin="round"/>';
		}).join('');
	}

	function draw(id, p, o) {
		var def = REG[id];
		o = o || {};
		if (!def) { return ''; }
		var D = D0;
		var act = o.act || {};
		var fmt = o.fmt || String;
		var units = o.units || {};
		var any = Object.keys(act).some(function (k) { return act[k]; });
		var g = def.geo(p);
		var allRaw = g.P2 ? g.P.concat(g.P2) : g.P;

		var w = span(allRaw.map(function (q) { return q[0]; }))[1];
		var h = span(allRaw.map(function (q) { return q[1]; }))[1];
		var k = 118 / Math.max(w, h);
		var sy = Math.max(1, 7 / (h * k));
		var T = function (q) { return [q[0] * k, q[1] * k * sy]; };

		var P = g.P.map(T);
		var P2 = g.P2 ? g.P2.map(T) : null;
		var H = g.H ? g.H.map(T) : null;
		var boundPts = (P2 ? P.concat(P2) : P);
		var pts = boundPts.concat(boundPts.map(function (q) { return add(q, D); }));

		var out = '';
		if (g.P2) {
			// Cable ladder: left rail + extruded rungs + right rail
			out += extrudePoly(P, D);
			var rungH = g.ladderH * 0.72;
			var rungT = Math.max(4, g.ladderT * k * sy);
			for (var ri = 0; ri < 4; ri++) {
				var frac = 0.14 + ri * 0.24;
				var r0 = add(T([g.ladderT, rungH]), D, frac);
				var r1 = add(T([g.ladderW - g.ladderT, rungH]), D, frac);
				out += '<path d="' + pathStr([r0, r1, [r1[0], r1[1] + rungT], [r0[0], r0[1] + rungT]]) + '" fill="#c8c8c8" stroke="#404040" stroke-width="0.9"/>';
			}
			out += extrudePoly(P2, D);
			out += '<path d="' + pathStr(P) + '" fill="#E4E4E4" stroke="#404040" stroke-width="1.4" stroke-linejoin="round"/>';
			out += '<path d="' + pathStr(P2) + '" fill="#E4E4E4" stroke="#404040" stroke-width="1.4" stroke-linejoin="round"/>';
		} else {
			out += extrudePoly(P, D);
			if (H) { out += '<path d="' + pathStr(H) + '" fill="#7a7a7a"/>'; }
			out += '<path d="' + pathStr(P) + (H ? pathStr(H) : '') + '" fill="#E4E4E4" fill-rule="evenodd" stroke="#404040" stroke-width="1.5" stroke-linejoin="round"/>';
		}

		var x0 = span(boundPts.map(function (q) { return q[0]; }))[0];
		var y1 = span(boundPts.map(function (q) { return q[1]; }))[1];
		var label = function (key) {
			return key === 'd' && (id === 'pipe' || id === 'fence_post') ? 'Ø d' : key;
		};
		var text = function (key) {
			if (!act[key]) { return label(key); }
			if (key === 'L') { return 'L = ' + fmt(o.L) + ' m'; }
			return label(key) + ' = ' + fmt(p[key]) + ' ' + (units[key] || 'mm');
		};
		var arrow = function (t, u) {
			var b = add(t, u, 8);
			var n = [-u[1], u[0]];
			return '<path d="M' + pt(t) + 'L' + pt(add(b, n, 3.2)) + 'L' + pt(add(b, n, -3.2)) + 'Z" fill="currentColor"/>';
		};
		var ext = function (a, b) {
			var d = [b[0] - a[0], b[1] - a[1]];
			var m = Math.hypot(d[0], d[1]) || 1;
			return 'M' + pt(add(a, d, 4 / m)) + 'L' + pt(add(b, d, 6 / m));
		};
		var group = function (key, inner) {
			return '<g class="pgco-wc-dim' + (act[key] ? ' is-on' : '') + '">' + inner + '</g>';
		};
		var sw = function (key) { return act[key] ? 2 : 1.2; };
		var dim = function (key, a, a2, b, b2, lx, ly, anchor) {
			pts.push(a2, b2, [lx - (anchor === 'end' ? 80 : 40), ly], [lx + (anchor === 'start' ? 80 : 40), ly]);
			var l = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) || 1;
			var u = [(b2[0] - a2[0]) / l, (b2[1] - a2[1]) / l];
			return group(key, '<path d="' + ext(a, a2) + ext(b, b2) + 'M' + pt(a2) + 'L' + pt(b2) + '" fill="none" stroke="currentColor" stroke-width="' + sw(key) + '"/>'
				+ arrow(a2, u) + arrow(b2, [-u[0], -u[1]])
				+ '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '">' + text(key) + '</text>');
		};

		var g2 = '';
		g.dims.h.forEach(function (d) {
			var a = T(d[1]);
			var b = T(d[2]);
			var y = y1 + 32;
			g2 += dim(d[0], a, [a[0], y], b, [b[0], y], (a[0] + b[0]) / 2, y + 18, 'middle');
		});
		g.dims.v.forEach(function (d) {
			var a = T(d[1]);
			var b = T(d[2]);
			var x = x0 - 30;
			g2 += dim(d[0], a, [x, a[1]], b, [x, b[1]], x - 8, (a[1] + b[1]) / 2 + 5, 'end');
		});
		if (o.showL !== false) {
			var q0 = boundPts.reduce(function (m, q) { return dot(q, PP) > dot(m, PP) ? q : m; }, boundPts[0]);
			var q1 = add(q0, D);
			var o0 = add(q0, PP, 28);
			var o1 = add(q1, PP, 28);
			g2 += dim('L', q0, o0, q1, o1, (o0[0] + o1[0]) / 2 + PP[0] * 14 + 8, (o0[1] + o1[1]) / 2 + PP[1] * 14 + 8, 'start');
		}
		g.dims.ld.forEach(function (d) {
			var a = T(d[1]);
			var b = add(a, d[2]);
			var l = Math.hypot(d[2][0], d[2][1]);
			var right = d[2][0] >= 0;
			pts.push(b, [b[0] + (right ? 70 : -70), b[1]]);
			g2 += group(d[0], '<path d="M' + pt(a) + 'L' + pt(b) + '" fill="none" stroke="currentColor" stroke-width="' + sw(d[0]) + '"/>'
				+ arrow(a, [d[2][0] / l, d[2][1] / l])
				+ '<text x="' + (b[0] + (right ? 6 : -6)).toFixed(1) + '" y="' + (b[1] + 5).toFixed(1) + '" text-anchor="' + (right ? 'start' : 'end') + '">' + text(d[0]) + '</text>');
		});

		var xa = pts.map(function (q) { return q[0]; });
		var ya = pts.map(function (q) { return q[1]; });
		var X0 = Math.min.apply(null, xa) - 10;
		var Y0 = Math.min.apply(null, ya) - 14;
		var X1 = Math.max.apply(null, xa) + 10;
		var Y1 = Math.max.apply(null, ya) + 14;
		var aria = String(o.label || 'شماتیک مقطع').replace(/[&<>"]/g, '');
		return '<svg class="pgco-wc-svg' + (any ? ' has-act' : '') + '" viewBox="' + X0.toFixed(0) + ' ' + Y0.toFixed(0) + ' ' + (X1 - X0).toFixed(0) + ' ' + (Y1 - Y0).toFixed(0) + '" role="img" aria-label="' + aria + '">' + out + g2 + '</svg>';
	}

	return { check: check, draw: draw, ids: Object.keys(REG) };
}));
