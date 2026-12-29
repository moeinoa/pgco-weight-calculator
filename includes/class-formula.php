<?php
/**
 * Safe formula engine: tokenizer, parser (AST), validator and evaluator. No eval().
 *
 * Grammar (lowest to highest precedence):
 *   comparison  < <= > >= == !=      (result 1 or 0, no chaining)
 *   additive    + -
 *   multiplic.  * /
 *   unary       - +
 *   power       ^                    (right associative)
 *   primary     number | variable | function(args) | (expr) | 'text' (lookup args only)
 *
 * Variables: field keys of a subcategory, `density` and `pi`.
 * Functions: sqrt, abs, min, max, round, ceil, floor, pow, if, lookup('table', key, 'column').
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

/**
 * Error raised for any invalid formula or failed evaluation (Persian message).
 */
class PGCO_WC_Formula_Exception extends Exception {}

/**
 * Formula parser and evaluator.
 */
final class PGCO_WC_Formula {

	public const MAX_LENGTH = 1000;
	private const MAX_DEPTH = 40;

	/**
	 * Allowed functions => [min args, max args].
	 */
	public const FUNCS = [
		'sqrt'   => [1, 1],
		'abs'    => [1, 1],
		'min'    => [2, 8],
		'max'    => [2, 8],
		'round'  => [1, 2],
		'ceil'   => [1, 1],
		'floor'  => [1, 1],
		'pow'    => [2, 2],
		'if'     => [3, 3],
		'lookup' => [3, 3],
	];

	/** @var array<int,array{t:string,v:mixed}> */
	private array $tokens;
	private int $pos   = 0;
	private int $depth = 0;

	/**
	 * @param array<int,array{t:string,v:mixed}> $tokens
	 */
	private function __construct(array $tokens) {
		$this->tokens = $tokens;
	}

	/**
	 * Convert Persian/Arabic digits and look-alike math symbols to ASCII.
	 */
	public static function normalize(string $s): string {
		return strtr(
			$s,
			[
				'۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
				'۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
				'٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
				'٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
				'٫' => '.', '٬' => '', '،' => ',',
				'×' => '*', '÷' => '/', '−' => '-', '–' => '-',
			]
		);
	}

	/**
	 * Parse a formula into an AST.
	 *
	 * @throws PGCO_WC_Formula_Exception
	 */
	public static function parse(string $formula): array {
		$formula = trim(self::normalize($formula));
		if ('' === $formula) {
			throw new PGCO_WC_Formula_Exception('فرمول خالی است');
		}
		if (strlen($formula) > self::MAX_LENGTH) {
			throw new PGCO_WC_Formula_Exception('فرمول بیش از حد طولانی است');
		}
		$parser = new self(self::tokenize($formula));
		$node   = $parser->parse_cmp();
		if (null !== $parser->peek()) {
			throw new PGCO_WC_Formula_Exception('بعد از پایان عبارت، نماد اضافه وجود دارد');
		}
		return $node;
	}

	/**
	 * Validate a formula without evaluating it.
	 *
	 * @param array<int,string>               $allowed_vars Allowed variable names.
	 * @param array<string,array<int,string>> $tables       Table id => column keys.
	 * @return string|null Error message or null when valid.
	 */
	public static function validate(string $formula, array $allowed_vars, array $tables = []): ?string {
		try {
			$vars = array_map('strtolower', $allowed_vars);
			$norm_tables = [];
			foreach ($tables as $tid => $cols) {
				$norm_tables[strtolower((string) $tid)] = array_map('strtolower', (array) $cols);
			}
			self::check(self::parse($formula), $vars, $norm_tables);
		} catch (PGCO_WC_Formula_Exception $e) {
			return $e->getMessage();
		}
		return null;
	}

	/**
	 * Evaluate a formula string or pre-parsed AST.
	 *
	 * @param string|array                                                                   $formula Formula text or AST.
	 * @param array<string,float|int|string>                                                 $vars    Variable values.
	 * @param array<string,array{columns:array<int,string>,rows:array<int,array<int,mixed>>}> $tables  Lookup tables.
	 * @throws PGCO_WC_Formula_Exception
	 */
	public static function evaluate(string|array $formula, array $vars, array $tables = []): float {
		$values = [];
		foreach ($vars as $k => $val) {
			$values[strtolower((string) $k)] = (float) $val;
		}
		$norm_tables = [];
		foreach ($tables as $tid => $tbl) {
			$norm_tables[strtolower((string) $tid)] = [
				'columns' => array_map('strtolower', (array) ($tbl['columns'] ?? [])),
				'rows'    => (array) ($tbl['rows'] ?? []),
			];
		}
		$ast    = is_array($formula) ? $formula : self::parse($formula);
		$result = self::run($ast, $values, $norm_tables);
		if (! is_finite($result)) {
			throw new PGCO_WC_Formula_Exception('نتیجه عدد معتبر نیست');
		}
		return $result;
	}

	/* ── tokenizer ─────────────────────────────────────────────────────── */

	/**
	 * @return array<int,array{t:string,v:mixed}>
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function tokenize(string $src): array {
		$tokens = [];
		$len    = strlen($src);
		$i      = 0;

		while ($i < $len) {
			$c = $src[$i];
			if (ctype_space($c)) {
				++$i;
				continue;
			}
			if (preg_match('/\G(?:\d+\.?\d*|\.\d+)/', $src, $m, 0, $i)) {
				$tokens[] = ['t' => 'num', 'v' => (float) $m[0]];
				$i       += strlen($m[0]);
				continue;
			}
			if (preg_match('/\G[A-Za-z_][A-Za-z0-9_]*/', $src, $m, 0, $i)) {
				$tokens[] = ['t' => 'id', 'v' => strtolower($m[0])];
				$i       += strlen($m[0]);
				continue;
			}
			if (preg_match('/\G(?:\'([^\']*)\'|"([^"]*)")/', $src, $m, 0, $i)) {
				$tokens[] = ['t' => 'str', 'v' => $m[2] ?? $m[1]];
				$i       += strlen($m[0]);
				continue;
			}
			$two = substr($src, $i, 2);
			if (in_array($two, ['<=', '>=', '==', '!='], true)) {
				$tokens[] = ['t' => 'op', 'v' => $two];
				$i       += 2;
				continue;
			}
			if (false !== strpos('+-*/^(),<>', $c)) {
				$tokens[] = ['t' => 'op', 'v' => $c];
				++$i;
				continue;
			}
			preg_match('/\G./su', $src, $m, 0, $i);
			throw new PGCO_WC_Formula_Exception('نویسه‌ی نامعتبر «' . ($m[0] ?? $c) . '»');
		}

		return $tokens;
	}

	/* ── parser ────────────────────────────────────────────────────────── */

	private function peek(): ?array {
		return $this->tokens[$this->pos] ?? null;
	}

	private function accept(string $op): bool {
		$t = $this->peek();
		if ($t && 'op' === $t['t'] && $op === $t['v']) {
			++$this->pos;
			return true;
		}
		return false;
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private function expect(string $op): void {
		if (! $this->accept($op)) {
			throw new PGCO_WC_Formula_Exception("«{$op}» لازم است");
		}
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private function parse_cmp(): array {
		if (++$this->depth > self::MAX_DEPTH) {
			throw new PGCO_WC_Formula_Exception('عبارت بیش از حد تودرتو است');
		}
		$left = $this->parse_add();
		foreach (['<=', '>=', '==', '!=', '<', '>'] as $op) {
			if ($this->accept($op)) {
				$left = ['bin', $op, $left, $this->parse_add()];
				break;
			}
		}
		--$this->depth;
		return $left;
	}

	private function parse_add(): array {
		$node = $this->parse_mul();
		while (true) {
			if ($this->accept('+')) {
				$node = ['bin', '+', $node, $this->parse_mul()];
			} elseif ($this->accept('-')) {
				$node = ['bin', '-', $node, $this->parse_mul()];
			} else {
				return $node;
			}
		}
	}

	private function parse_mul(): array {
		$node = $this->parse_unary();
		while (true) {
			if ($this->accept('*')) {
				$node = ['bin', '*', $node, $this->parse_unary()];
			} elseif ($this->accept('/')) {
				$node = ['bin', '/', $node, $this->parse_unary()];
			} else {
				return $node;
			}
		}
	}

	private function parse_unary(): array {
		if ($this->accept('-')) {
			return ['neg', $this->parse_unary()];
		}
		if ($this->accept('+')) {
			return $this->parse_unary();
		}
		return $this->parse_pow();
	}

	private function parse_pow(): array {
		$base = $this->parse_primary();
		if ($this->accept('^')) {
			return ['bin', '^', $base, $this->parse_unary()];
		}
		return $base;
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private function parse_primary(): array {
		$t = $this->peek();
		if (null === $t) {
			throw new PGCO_WC_Formula_Exception('عبارت ناقص است');
		}
		++$this->pos;

		if ('num' === $t['t']) {
			return ['num', $t['v']];
		}
		if ('str' === $t['t']) {
			return ['str', $t['v']];
		}
		if ('id' === $t['t']) {
			if (! $this->accept('(')) {
				return ['var', $t['v']];
			}
			$name = $t['v'];
			if (! isset(self::FUNCS[$name])) {
				throw new PGCO_WC_Formula_Exception("تابع «{$name}» وجود ندارد");
			}
			$args = [];
			if (! $this->accept(')')) {
				do {
					$args[] = $this->parse_cmp();
				} while ($this->accept(','));
				$this->expect(')');
			}
			[$min, $max] = self::FUNCS[$name];
			if (count($args) < $min || count($args) > $max) {
				throw new PGCO_WC_Formula_Exception("تابع «{$name}» باید بین {$min} تا {$max} آرگومان بگیرد");
			}
			return ['call', $name, $args];
		}
		if ('op' === $t['t'] && '(' === $t['v']) {
			$node = $this->parse_cmp();
			$this->expect(')');
			return $node;
		}
		throw new PGCO_WC_Formula_Exception('نماد غیرمنتظره «' . $t['v'] . '»');
	}

	/* ── validation ────────────────────────────────────────────────────── */

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function check(array $n, array $vars, array $tables): void {
		switch ($n[0]) {
			case 'num':
				return;
			case 'str':
				throw new PGCO_WC_Formula_Exception('متن فقط به‌عنوان آرگومان lookup مجاز است');
			case 'var':
				if ('pi' !== $n[1] && ! in_array($n[1], $vars, true)) {
					throw new PGCO_WC_Formula_Exception("متغیر «{$n[1]}» تعریف نشده است");
				}
				return;
			case 'neg':
				self::check($n[1], $vars, $tables);
				return;
			case 'bin':
				self::check($n[2], $vars, $tables);
				self::check($n[3], $vars, $tables);
				return;
			case 'call':
				if ('lookup' === $n[1]) {
					[$table, $key, $col] = $n[2];
					if ('str' !== $table[0] || 'str' !== $col[0]) {
						throw new PGCO_WC_Formula_Exception("در lookup شناسه‌ی جدول و نام ستون باید داخل ' ' باشند");
					}
					$tid = strtolower((string) $table[1]);
					if (! isset($tables[$tid])) {
						throw new PGCO_WC_Formula_Exception("جدول «{$table[1]}» وجود ندارد");
					}
					if (! in_array(strtolower((string) $col[1]), $tables[$tid], true)) {
						throw new PGCO_WC_Formula_Exception("ستون «{$col[1]}» در جدول «{$table[1]}» وجود ندارد");
					}
					self::check($key, $vars, $tables);
					return;
				}
				foreach ($n[2] as $arg) {
					self::check($arg, $vars, $tables);
				}
				return;
		}
		throw new PGCO_WC_Formula_Exception('گره نامعتبر');
	}

	/* ── evaluation ────────────────────────────────────────────────────── */

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function run(array $n, array $v, array $tables): float {
		switch ($n[0]) {
			case 'num':
				return (float) $n[1];
			case 'var':
				if ('pi' === $n[1]) {
					return M_PI;
				}
				if (! array_key_exists($n[1], $v)) {
					throw new PGCO_WC_Formula_Exception("متغیر «{$n[1]}» مقدار ندارد");
				}
				return $v[$n[1]];
			case 'neg':
				return -self::run($n[1], $v, $tables);
			case 'bin':
				return self::binary($n[1], self::run($n[2], $v, $tables), self::run($n[3], $v, $tables));
			case 'call':
				return self::call($n[1], $n[2], $v, $tables);
		}
		throw new PGCO_WC_Formula_Exception('متن در اینجا مجاز نیست');
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function binary(string $op, float $a, float $b): float {
		return match ($op) {
			'+'  => $a + $b,
			'-'  => $a - $b,
			'*'  => $a * $b,
			'/'  => abs($b) < 1e-12 ? throw new PGCO_WC_Formula_Exception('تقسیم بر صفر') : $a / $b,
			'^'  => self::power($a, $b),
			'<'  => $a < $b ? 1.0 : 0.0,
			'>'  => $a > $b ? 1.0 : 0.0,
			'<=' => $a <= $b ? 1.0 : 0.0,
			'>=' => $a >= $b ? 1.0 : 0.0,
			'==' => abs($a - $b) < 1e-9 ? 1.0 : 0.0,
			'!=' => abs($a - $b) < 1e-9 ? 0.0 : 1.0,
			default => throw new PGCO_WC_Formula_Exception('عملگر نامعتبر'),
		};
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function power(float $a, float $b): float {
		$r = pow($a, $b);
		if (is_nan($r) || is_infinite($r)) {
			throw new PGCO_WC_Formula_Exception('توان نامعتبر');
		}
		return (float) $r;
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function call(string $name, array $args, array $v, array $tables): float {
		if ('if' === $name) {
			$cond = self::run($args[0], $v, $tables);
			return abs($cond) > 1e-12 ? self::run($args[1], $v, $tables) : self::run($args[2], $v, $tables);
		}
		if ('lookup' === $name) {
			return self::lookup($args, $v, $tables);
		}

		$vals = [];
		foreach ($args as $arg) {
			$vals[] = self::run($arg, $v, $tables);
		}

		return match ($name) {
			'sqrt'  => $vals[0] < 0 ? throw new PGCO_WC_Formula_Exception('ریشه‌ی عدد منفی') : sqrt($vals[0]),
			'abs'   => abs($vals[0]),
			'min'   => (float) min($vals),
			'max'   => (float) max($vals),
			'round' => round($vals[0], (int) ($vals[1] ?? 0)),
			'ceil'  => (float) ceil($vals[0]),
			'floor' => (float) floor($vals[0]),
			'pow'   => self::power($vals[0], $vals[1]),
			default => throw new PGCO_WC_Formula_Exception("تابع «{$name}» وجود ندارد"),
		};
	}

	/**
	 * @throws PGCO_WC_Formula_Exception
	 */
	private static function lookup(array $args, array $v, array $tables): float {
		if ('str' !== $args[0][0] || 'str' !== $args[2][0]) {
			throw new PGCO_WC_Formula_Exception('آرگومان‌های جدول و ستون در lookup باید متن باشند');
		}
		$tid = strtolower((string) $args[0][1]);
		$col = strtolower((string) $args[2][1]);
		if (! isset($tables[$tid])) {
			throw new PGCO_WC_Formula_Exception("جدول «{$tid}» وجود ندارد");
		}
		$ci = array_search($col, $tables[$tid]['columns'], true);
		if (false === $ci) {
			throw new PGCO_WC_Formula_Exception("ستون «{$col}» در جدول «{$tid}» وجود ندارد");
		}
		$key = self::run($args[1], $v, $tables);
		foreach ($tables[$tid]['rows'] as $row) {
			if (isset($row[0]) && abs((float) $row[0] - $key) < 1e-9) {
				return (float) ($row[$ci] ?? 0);
			}
		}
		throw new PGCO_WC_Formula_Exception('مقدار ' . $key . ' در جدول «' . $tid . '» نیست');
	}
}
