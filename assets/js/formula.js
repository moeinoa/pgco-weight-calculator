/**
 * Safe formula engine (no eval): exact JS twin of includes/class-formula.php.
 * Exposes window.PGCOFormula (and module.exports for Node parity tests).
 */
(function (root, factory) {
	'use strict';
	if (typeof module === 'object' && module.exports) {
		module.exports = factory();
	} else {
		root.PGCOFormula = factory();
	}
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	var FUNCS = {
		sqrt: [1, 1], abs: [1, 1], min: [2, 8], max: [2, 8], round: [1, 2],
		ceil: [1, 1], floor: [1, 1], pow: [2, 2], 'if': [3, 3], lookup: [3, 3]
	};
	var MAX_LENGTH = 1000;
	var MAX_DEPTH = 40;

	function FormulaError(message) {
		this.name = 'FormulaError';
		this.message = message;
	}
	FormulaError.prototype = Object.create(Error.prototype);
	FormulaError.prototype.constructor = FormulaError;

	var CHAR_MAP = {
		'۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
		'٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
		'٫': '.', '٬': '', '،': ',', '×': '*', '÷': '/', '−': '-', '–': '-'
	};

	function normalize(s) {
		return String(s).replace(/[۰-۹٠-٩٫٬،×÷−–]/g, function (c) {
			return CHAR_MAP[c];
		});
	}

	function tokenize(src) {
		var tokens = [];
		var i = 0;
		var len = src.length;
		var re = {
			ws: /[ \t\n\v\f\r]/,
			num: /(?:[0-9]+\.?[0-9]*|\.[0-9]+)/y,
			id: /[A-Za-z_][A-Za-z0-9_]*/y,
			str: /(?:'([^']*)'|"([^"]*)")/y
		};
		var m;
		while (i < len) {
			var c = src.charAt(i);
			if (re.ws.test(c)) { i++; continue; }
			re.num.lastIndex = i;
			if ((m = re.num.exec(src))) {
				tokens.push({ t: 'num', v: parseFloat(m[0]) });
				i += m[0].length;
				continue;
			}
			re.id.lastIndex = i;
			if ((m = re.id.exec(src))) {
				tokens.push({ t: 'id', v: m[0].toLowerCase() });
				i += m[0].length;
				continue;
			}
			re.str.lastIndex = i;
			if ((m = re.str.exec(src))) {
				tokens.push({ t: 'str', v: m[2] !== undefined ? m[2] : m[1] });
				i += m[0].length;
				continue;
			}
			var two = src.substr(i, 2);
			if (two === '<=' || two === '>=' || two === '==' || two === '!=') {
				tokens.push({ t: 'op', v: two });
				i += 2;
				continue;
			}
			if ('+-*/^(),<>'.indexOf(c) !== -1) {
				tokens.push({ t: 'op', v: c });
				i++;
				continue;
			}
			throw new FormulaError('نویسه‌ی نامعتبر «' + c + '»');
		}
		return tokens;
	}

	function Parser(tokens) {
		this.tokens = tokens;
		this.pos = 0;
		this.depth = 0;
	}
	Parser.prototype.peek = function () { return this.pos < this.tokens.length ? this.tokens[this.pos] : null; };
	Parser.prototype.accept = function (op) {
		var t = this.peek();
		if (t && t.t === 'op' && t.v === op) { this.pos++; return true; }
		return false;
	};
	Parser.prototype.expect = function (op) {
		if (!this.accept(op)) { throw new FormulaError('«' + op + '» لازم است'); }
	};
	Parser.prototype.cmp = function () {
		if (++this.depth > MAX_DEPTH) { throw new FormulaError('عبارت بیش از حد تودرتو است'); }
		var left = this.add();
		var ops = ['<=', '>=', '==', '!=', '<', '>'];
		for (var i = 0; i < ops.length; i++) {
			if (this.accept(ops[i])) { left = ['bin', ops[i], left, this.add()]; break; }
		}
		this.depth--;
		return left;
	};
	Parser.prototype.add = function () {
		var node = this.mul();
		for (;;) {
			if (this.accept('+')) { node = ['bin', '+', node, this.mul()]; }
			else if (this.accept('-')) { node = ['bin', '-', node, this.mul()]; }
			else { return node; }
		}
	};
	Parser.prototype.mul = function () {
		var node = this.unary();
		for (;;) {
			if (this.accept('*')) { node = ['bin', '*', node, this.unary()]; }
			else if (this.accept('/')) { node = ['bin', '/', node, this.unary()]; }
			else { return node; }
		}
	};
	Parser.prototype.unary = function () {
		if (this.accept('-')) { return ['neg', this.unary()]; }
		if (this.accept('+')) { return this.unary(); }
		return this.pow();
	};
	Parser.prototype.pow = function () {
		var base = this.primary();
		if (this.accept('^')) { return ['bin', '^', base, this.unary()]; }
		return base;
	};
	Parser.prototype.primary = function () {
		var t = this.peek();
		if (t === null) { throw new FormulaError('عبارت ناقص است'); }
		this.pos++;
		if (t.t === 'num') { return ['num', t.v]; }
		if (t.t === 'str') { return ['str', t.v]; }
		if (t.t === 'id') {
			if (!this.accept('(')) { return ['var', t.v]; }
			var name = t.v;
			if (!Object.prototype.hasOwnProperty.call(FUNCS, name)) {
				throw new FormulaError('تابع «' + name + '» وجود ندارد');
			}
			var args = [];
			if (!this.accept(')')) {
				do { args.push(this.cmp()); } while (this.accept(','));
				this.expect(')');
			}
			if (args.length < FUNCS[name][0] || args.length > FUNCS[name][1]) {
				throw new FormulaError('تعداد آرگومان‌های «' + name + '» نامعتبر است');
			}
			return ['call', name, args];
		}
		if (t.t === 'op' && t.v === '(') {
			var node = this.cmp();
			this.expect(')');
			return node;
		}
		throw new FormulaError('نماد غیرمنتظره «' + t.v + '»');
	};

	function parse(formula) {
		formula = normalize(formula).trim();
		if (!formula) { throw new FormulaError('فرمول خالی است'); }
		if (formula.length > MAX_LENGTH) { throw new FormulaError('فرمول بیش از حد طولانی است'); }
		var parser = new Parser(tokenize(formula));
		var node = parser.cmp();
		if (parser.peek() !== null) { throw new FormulaError('بعد از پایان عبارت، نماد اضافه وجود دارد'); }
		return node;
	}

	function power(a, b) {
		var r = Math.pow(a, b);
		if (isNaN(r) || !isFinite(r)) { throw new FormulaError('توان نامعتبر'); }
		return r;
	}

	function binary(op, a, b) {
		switch (op) {
			case '+': return a + b;
			case '-': return a - b;
			case '*': return a * b;
			case '/':
				if (Math.abs(b) < 1e-12) { throw new FormulaError('تقسیم بر صفر'); }
				return a / b;
			case '^': return power(a, b);
			case '<': return a < b ? 1 : 0;
			case '>': return a > b ? 1 : 0;
			case '<=': return a <= b ? 1 : 0;
			case '>=': return a >= b ? 1 : 0;
			case '==': return Math.abs(a - b) < 1e-9 ? 1 : 0;
			case '!=': return Math.abs(a - b) < 1e-9 ? 0 : 1;
		}
		throw new FormulaError('عملگر نامعتبر');
	}

	function phpRound(v, places) {
		var f = Math.pow(10, places);
		var x = parseFloat((v * f).toPrecision(15));
		return (x < 0 ? -Math.round(-x) : Math.round(x)) / f;
	}

	function lookup(args, v, tables) {
		if (args[0][0] !== 'str' || args[2][0] !== 'str') {
			throw new FormulaError('آرگومان‌های جدول و ستون در lookup باید متن باشند');
		}
		var tid = String(args[0][1]).toLowerCase();
		var col = String(args[2][1]).toLowerCase();
		if (!tables || !Object.prototype.hasOwnProperty.call(tables, tid)) {
			throw new FormulaError('جدول «' + tid + '» وجود ندارد');
		}
		var cols = (tables[tid].columns || []).map(function (c) { return String(c).toLowerCase(); });
		var ci = cols.indexOf(col);
		if (ci === -1) { throw new FormulaError('ستون «' + col + '» در جدول «' + tid + '» وجود ندارد'); }
		var key = run(args[1], v, tables);
		var rows = tables[tid].rows || [];
		for (var i = 0; i < rows.length; i++) {
			if (Math.abs(Number(rows[i][0]) - key) < 1e-9) {
				return Number(rows[i][ci]);
			}
		}
		throw new FormulaError('مقدار ' + key + ' در جدول «' + tid + '» نیست');
	}

	function call(name, args, v, tables) {
		if (name === 'if') {
			return Math.abs(run(args[0], v, tables)) > 1e-12 ? run(args[1], v, tables) : run(args[2], v, tables);
		}
		if (name === 'lookup') {
			return lookup(args, v, tables);
		}
		var vals = args.map(function (a) { return run(a, v, tables); });
		switch (name) {
			case 'sqrt':
				if (vals[0] < 0) { throw new FormulaError('ریشه‌ی عدد منفی'); }
				return Math.sqrt(vals[0]);
			case 'abs': return Math.abs(vals[0]);
			case 'min': return Math.min.apply(null, vals);
			case 'max': return Math.max.apply(null, vals);
			case 'round': return phpRound(vals[0], vals.length > 1 ? Math.trunc(vals[1]) : 0);
			case 'ceil': return Math.ceil(vals[0]);
			case 'floor': return Math.floor(vals[0]);
			case 'pow': return power(vals[0], vals[1]);
		}
		throw new FormulaError('تابع «' + name + '» وجود ندارد');
	}

	function run(n, v, tables) {
		switch (n[0]) {
			case 'num': return n[1];
			case 'var':
				if (n[1] === 'pi') { return Math.PI; }
				if (!Object.prototype.hasOwnProperty.call(v, n[1])) {
					throw new FormulaError('متغیر «' + n[1] + '» مقدار ندارد');
				}
				return v[n[1]];
			case 'neg': return -run(n[1], v, tables);
			case 'bin': return binary(n[1], run(n[2], v, tables), run(n[3], v, tables));
			case 'call': return call(n[1], n[2], v, tables);
		}
		throw new FormulaError('متن در اینجا مجاز نیست');
	}

	function evaluate(formula, vars, tables) {
		var values = {};
		Object.keys(vars || {}).forEach(function (k) {
			values[k.toLowerCase()] = Number(vars[k]);
		});
		var normTables = {};
		Object.keys(tables || {}).forEach(function (tid) {
			normTables[tid.toLowerCase()] = tables[tid];
		});
		var ast = Array.isArray(formula) ? formula : parse(formula);
		var result = run(ast, values, normTables);
		if (!isFinite(result)) { throw new FormulaError('نتیجه عدد معتبر نیست'); }
		return result;
	}

	return {
		FormulaError: FormulaError,
		normalize: normalize,
		parse: parse,
		evaluate: evaluate
	};
}));
