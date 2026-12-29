<?php
/**
 * Public AJAX handlers for live weight + price calculation and list submission,
 * plus registration of `weight-list` in theme forms and printable HTML table rendering
 * for the admin inbox.
 *
 * Uses admin-ajax.php (wp_ajax + wp_ajax_nopriv) so guest visitors work even when
 * the WordPress REST API is restricted to logged-in users.
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Rest {

	public const NAMESPACE = 'pgco-wc/v1';
	public const FORM_KEY  = 'weight-list';
	public const META_DATA = '_pgco_wc_lead_data';

	public static function init(): void {
		add_action('wp_ajax_pgco_wc_price', [self::class, 'ajax_price']);
		add_action('wp_ajax_nopriv_pgco_wc_price', [self::class, 'ajax_price']);
		add_action('wp_ajax_pgco_wc_submit', [self::class, 'ajax_submit']);
		add_action('wp_ajax_nopriv_pgco_wc_submit', [self::class, 'ajax_submit']);

		// Register form in theme inbox dropdown, column & detail view with Persian labels.
		add_filter('pgco_forms_definitions', [self::class, 'register_theme_form']);

		// Standalone printable RTL HTML table for admin leads.
		add_action('admin_post_pgco_wc_lead_sheet', [self::class, 'render_lead_sheet']);

		// Show the HTML table inline on the theme's lead detail page.
		add_action('admin_footer', [self::class, 'render_lead_inline_table']);
	}

	/**
	 * Register `weight-list` in theme's pgco_forms_definitions().
	 *
	 * @param array<string,array<string,mixed>> $defs
	 * @return array<string,array<string,mixed>>
	 */
	public static function register_theme_form(array $defs): array {
		$defs[self::FORM_KEY] = [
			'label'  => 'لیست محاسبه وزن آهن‌آلات',
			'fields' => [
				'name'  => ['نام و نام خانوادگی', 'text', true, 120],
				'phone' => ['شماره تماس', 'mobile', true, 20],
				'note'  => ['توضیحات تکمیلی', 'textarea', false, 500],
				'list'  => ['خلاصه لیست', 'textarea', true, 5000],
			],
		];
		return $defs;
	}

	/**
	 * Public AJAX: live weight + price lookup.
	 */
	public static function ajax_price(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- public read-only price lookup on cached pages
		$pid    = sanitize_key((string) wp_unslash($_POST['pid'] ?? ''));
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$sid    = sanitize_key((string) wp_unslash($_POST['sid'] ?? ''));
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$length = (float) ($_POST['length'] ?? 0);
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$qty    = (float) ($_POST['qty'] ?? 1);
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$raw_vals = isset($_POST['values']) ? wp_unslash((string) $_POST['values']) : '';
		$values   = is_string($raw_vals) && '' !== $raw_vals ? json_decode($raw_vals, true) : [];
		$values   = is_array($values) ? $values : [];

		if ('' === $pid || '' === $sid) {
			wp_send_json(['error' => 'مقطع یا زیردسته مشخص نشده است.'], 400);
		}
		if ($length <= 0) {
			$length = 0.0;
		}
		if ($qty <= 0) {
			$qty = 1.0;
		}

		$clean_values = self::sanitize_values($values);
		$weight = PGCO_WC_Catalog::compute($pid, $sid, $clean_values, $length, $qty, true);
		if (isset($weight['error'])) {
			wp_send_json(['error' => $weight['error']], 400);
		}

		$price = PGCO_WC_Price_Engine::price_for($pid, $sid, $weight, false);

		wp_send_json([
			'status'      => (string) $price['status'],
			'unit_price'  => (int) $price['unit_price'],
			'total_price' => (int) $price['total_price'],
			'unit_label'  => (string) $price['unit_label'],
			'estimated'   => ! empty($price['estimated']),
			'weight'      => [
				'weight_per_meter' => $weight['weight_per_meter'],
				'unit_weight'      => $weight['unit_weight'],
				'total_weight'     => $weight['total_weight'],
				'total_weight_ton' => $weight['total_weight_ton'],
				'area_mm2'         => $weight['area_mm2'],
				'total_length'     => $weight['total_length'],
				'length'           => $weight['length'],
				'qty'              => $weight['qty'],
				'count_unit'       => $weight['count_unit'],
			],
		], 200);
	}

	/**
	 * Public AJAX: submit estimate list to sales expert (saves in theme pgco_lead inbox).
	 */
	public static function ajax_submit(): void {
		// Honeypot check
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- public form on cached pages; protected by honeypot + IP rate limit
		$hp = trim((string) wp_unslash($_POST['hp'] ?? ''));
		if ('' !== $hp) {
			wp_send_json(['ok' => true, 'message' => 'درخواست شما ثبت شد.'], 200);
		}

		// Simple hourly rate limit per IP hash (10 requests/hour)
		$ip      = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
		$ip_hash = substr(hash('sha256', $ip . wp_salt('auth')), 0, 16);
		$rl_key  = 'pgco_wc_rl_' . $ip_hash;
		$hits    = (int) get_transient($rl_key);
		if ($hits >= 10) {
			wp_send_json(['ok' => false, 'error' => 'تعداد درخواست‌های شما در یک ساعت گذشته بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.'], 429);
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$name  = sanitize_text_field((string) wp_unslash($_POST['name'] ?? ''));
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$phone = PGCO_WC_Formula::normalize(sanitize_text_field((string) wp_unslash($_POST['phone'] ?? '')));
		$phone = (string) preg_replace('/[^\d+]/u', '', $phone);
		if (str_starts_with($phone, '+98')) {
			$phone = '0' . substr($phone, 3);
		} elseif (str_starts_with($phone, '98') && 12 === strlen($phone)) {
			$phone = '0' . substr($phone, 2);
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$note  = sanitize_textarea_field((string) wp_unslash($_POST['note'] ?? ''));
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$page  = esc_url_raw((string) wp_unslash($_POST['page'] ?? ''));
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$raw_items = isset($_POST['items']) ? wp_unslash((string) $_POST['items']) : '';
		$items     = is_string($raw_items) && '' !== $raw_items ? json_decode($raw_items, true) : [];

		$name_len = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : strlen($name);
		if ('' === $name || $name_len < 2) {
			wp_send_json(['ok' => false, 'error' => 'لطفاً نام و نام خانوادگی را وارد کنید.'], 400);
		}
		if (! preg_match('/^09\d{9}$/u', $phone)) {
			wp_send_json(['ok' => false, 'error' => 'شماره موبایل معتبر نیست (مثال: 09123456789).'], 400);
		}
		if (! is_array($items) || empty($items)) {
			wp_send_json(['ok' => false, 'error' => 'لیست محاسبه‌ها خالی است.'], 400);
		}

		// Recompute weights & prices server-side
		$structured  = [];
		$total_kg    = 0.0;
		$total_price = 0;
		$has_contact = false;

		foreach (array_slice($items, 0, 50) as $row) {
			if (! is_array($row)) {
				continue;
			}
			$pid    = sanitize_key((string) ($row['pid'] ?? ''));
			$sid    = sanitize_key((string) ($row['sid'] ?? ''));
			$length = (float) ($row['length'] ?? 0);
			$qty    = (float) ($row['qty'] ?? 1);
			$vals   = self::sanitize_values(is_array($row['values'] ?? null) ? $row['values'] : []);

			$found = PGCO_WC_Catalog::find_subcategory($pid, $sid, true);
			if (! $found) {
				continue;
			}
			$w = PGCO_WC_Catalog::compute($pid, $sid, $vals, $length, $qty, true);
			if (isset($w['error'])) {
				continue;
			}
			$p = PGCO_WC_Price_Engine::price_for($pid, $sid, $w, false);

			$total_kg += (float) $w['total_weight'];
			if ((int) $p['total_price'] > 0) {
				$total_price += (int) $p['total_price'];
			} else {
				$has_contact = true;
			}

			$spec_parts = [];
			foreach ((array) ($found['sub']['fields'] ?? []) as $f) {
				$k = (string) ($f['key'] ?? '');
				if (isset($vals[$k]) && '' !== $vals[$k]) {
					$spec_parts[] = $f['label'] . ': ' . $vals[$k] . (! empty($f['unit']) ? ' ' . $f['unit'] : '');
				}
			}

			$structured[] = [
				'title'            => (string) $found['sub']['title'],
				'specs'            => implode(' · ', $spec_parts),
				'length'           => (float) $w['length'],
				'qty'              => (float) $w['qty'],
				'count_unit'       => (string) $w['count_unit'],
				'unit_weight'      => (float) $w['unit_weight'],
				'total_weight'     => (float) $w['total_weight'],
				'total_weight_ton' => (float) $w['total_weight_ton'],
				'unit_price'       => (int) $p['unit_price'],
				'total_price'      => (int) $p['total_price'],
				'unit_label'       => (string) $p['unit_label'],
				'estimated'        => ! empty($p['estimated']),
			];
		}

		if (! $structured) {
			wp_send_json(['ok' => false, 'error' => 'ردیف معتبری در لیست یافت نشد.'], 400);
		}

		$lead_data = [
			'items'       => $structured,
			'total_kg'    => round($total_kg, 2),
			'total_ton'   => round($total_kg / 1000, 3),
			'total_price' => $total_price,
			'has_contact' => $has_contact,
		];

		// Compact summary for the inbox list preview column.
		$preview_summary = sprintf(
			'%d ردیف | جمع وزن: %s کیلوگرم (%s تن)%s',
			count($structured),
			round($total_kg, 2),
			round($total_kg / 1000, 3),
			$total_price > 0 ? ' | برآورد: ' . number_format($total_price) . ' تومان' : ''
		);

		$lead_fields = [
			'name'  => $name,
			'phone' => $phone,
			'note'  => $note,
			'list'  => $preview_summary,
		];

		$lead_id = 0;
		if (function_exists('pgco_lead_create')) {
			$lead_id = (int) pgco_lead_create(self::FORM_KEY, 'لیست محاسبه وزن آهن‌آلات', $lead_fields, [
				'page'    => $page,
				'ip'      => $ip,
				'ip_hash' => $ip_hash,
				'ua'      => (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''),
				'source'  => 'weight-calculator',
			]);
			if ($lead_id > 0) {
				update_post_meta($lead_id, self::META_DATA, $lead_data);
				update_post_meta($lead_id, '_pgco_attachment', [
					'url'  => self::sheet_url($lead_id),
					'name' => 'مشاهده و چاپ جدول برآورد هزینه',
				]);
				if (function_exists('pgco_forms_notify')) {
					pgco_forms_notify($lead_id);
				}
			}
		} else {
			$to      = (string) get_option('admin_email');
			$subject = 'لیست جدید محاسبه وزن — ' . $name;
			$body    = "نام: {$name}\nموبایل: {$phone}\n" . ('' !== $note ? "توضیحات: {$note}\n" : '') . "\n{$preview_summary}\n";
			wp_mail($to, $subject, $body);
		}

		set_transient($rl_key, $hits + 1, HOUR_IN_SECONDS);
		do_action('pgco_wc_lead_submitted', $lead_id, $lead_fields);

		wp_send_json([
			'ok'      => true,
			'message' => 'لیست شما با موفقیت ثبت شد. کارشناس فروش به‌زودی با شما تماس می‌گیرد.',
		], 200);
	}

	/**
	 * URL of the standalone printable RTL HTML table for a lead.
	 */
	public static function sheet_url(int $lead_id): string {
		return admin_url('admin-post.php?action=pgco_wc_lead_sheet&lead=' . $lead_id);
	}

	/**
	 * Render standalone white-paper printable RTL HTML table for admin leads.
	 */
	public static function render_lead_sheet(): void {
		if (! current_user_can('pgco_manage_leads') && ! current_user_can('manage_options')) {
			wp_die('دسترسی غیرمجاز.', '', ['response' => 403]);
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$lead_id = isset($_GET['lead']) ? absint($_GET['lead']) : 0;
		$data    = $lead_id ? get_post_meta($lead_id, self::META_DATA, true) : null;
		if (! $lead_id || ! is_array($data) || empty($data['items'])) {
			wp_die('اطلاعات جدول برای این پیام یافت نشد.', '', ['response' => 404]);
		}

		$fields = (array) get_post_meta($lead_id, '_pgco_fields', true);
		$name   = (string) ($fields['name'] ?? '');
		$phone  = (string) ($fields['phone'] ?? '');
		$note   = (string) ($fields['note'] ?? '');
		$date   = wp_date('Y/m/d - H:i', (int) get_post_time('U', false, $lead_id));
		?>
<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<title>لیست برآورد هزینه — <?php echo esc_html($name); ?></title>
<style>
	* { box-sizing: border-box; }
	body { font-family: Tahoma, Vazirmatn, sans-serif; color: #111; background: #fff; margin: 24px; direction: rtl; font-size: 13px; }
	.head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #d71a20; padding-bottom: 12px; margin-bottom: 16px; gap: 16px; flex-wrap: wrap; }
	h1 { margin: 0 0 6px; font-size: 20px; color: #111; }
	.meta { color: #444; line-height: 1.9; font-size: 13px; }
	.print-btn { background: #d71a20; color: #fff; border: 0; border-radius: 6px; padding: 10px 18px; font: inherit; font-weight: 700; cursor: pointer; }
	table { width: 100%; border-collapse: collapse; margin-top: 12px; }
	th, td { border: 1px solid #bbb; padding: 9px 10px; text-align: right; vertical-align: middle; }
	thead th { background: #efefef; font-weight: 700; }
	.sub { display: block; color: #555; font-size: 11px; margin-top: 3px; }
	.totals { margin-top: 14px; border: 1px solid #ccc; background: #f7f7f7; padding: 12px 14px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; font-size: 14px; }
	.totals strong.price { color: #b71c1c; }
	.note { margin-top: 12px; padding: 10px 12px; border: 1px solid #ddd; background: #fafafa; }
	@media print {
		body { margin: 0; }
		.print-btn { display: none; }
		thead th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
		.totals { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
	}
</style>
</head>
<body>
	<div class="head">
		<div>
			<h1>لیست برآورد هزینه</h1>
			<div class="meta">
				<strong>نام مشتری:</strong> <?php echo esc_html($name); ?> &nbsp;|&nbsp;
				<strong>شماره تماس:</strong> <span dir="ltr"><?php echo esc_html($phone); ?></span> &nbsp;|&nbsp;
				<strong>تاریخ:</strong> <?php echo esc_html($date); ?>
			</div>
		</div>
		<button type="button" class="print-btn" onclick="window.print()">چاپ برگه</button>
	</div>

	<?php echo self::build_table_html($data); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside build_table_html ?>

	<?php if ('' !== $note) : ?>
		<div class="note"><strong>توضیحات مشتری:</strong> <?php echo nl2br(esc_html($note)); ?></div>
	<?php endif; ?>
</body>
</html>
		<?php
		exit;
	}

	/**
	 * Inject the structured HTML table inline on the theme's lead detail screen (`?page=pgco-leads&lead=ID`).
	 */
	public static function render_lead_inline_table(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if (! isset($_GET['page'], $_GET['lead']) || 'pgco-leads' !== sanitize_key((string) wp_unslash($_GET['page']))) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$lead_id = absint($_GET['lead']);
		if (! $lead_id || get_post_meta($lead_id, '_pgco_form', true) !== self::FORM_KEY) {
			return;
		}
		$data = get_post_meta($lead_id, self::META_DATA, true);
		if (! is_array($data) || empty($data['items'])) {
			return;
		}

		$table_html = self::build_table_html($data);
		$sheet_url  = self::sheet_url($lead_id);
		?>
		<style>
			.pgco-wc-lead-box { margin-top: 14px; }
			.pgco-wc-lead-box table { width: 100%; border-collapse: collapse; font-size: 12.5px; background: #fff; }
			.pgco-wc-lead-box th, .pgco-wc-lead-box td { border: 1px solid #dcdcde; padding: 8px 10px; text-align: right; vertical-align: middle; }
			.pgco-wc-lead-box thead th { background: #f0f0f1; font-weight: 700; }
			.pgco-wc-lead-box .sub { display: block; color: #646970; font-size: 11px; margin-top: 2px; }
			.pgco-wc-lead-box .totals { margin-top: 10px; padding: 10px 12px; background: #f6f7f7; border: 1px solid #dcdcde; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
			.pgco-wc-lead-box .totals strong.price { color: #b71c1c; }
		</style>
		<template id="pgco-wc-lead-tpl">
			<div class="pgco-wc-lead-box">
				<?php echo $table_html; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside build_table_html ?>
				<p style="margin:10px 0 0;"><a class="button button-primary" href="<?php echo esc_url($sheet_url); ?>" target="_blank" rel="noopener">مشاهده / چاپ برگه‌ی جدول</a></p>
			</div>
		</template>
		<script>
		(function () {
			var tpl = document.getElementById('pgco-wc-lead-tpl');
			var rows = document.querySelector('.pgco-inbox__rows');
			if (!tpl || !rows) { return; }
			var card = rows.closest('.pgco-inbox__card');
			if (card) { card.appendChild(tpl.content.cloneNode(true)); }
		})();
		</script>
		<?php
	}

	/**
	 * Build escaped RTL HTML table + totals markup for a structured weight-list lead.
	 */
	private static function build_table_html(array $data): string {
		$items = (array) ($data['items'] ?? []);
		$html  = '<table><thead><tr><th>مشخصات محصول</th><th>تعداد</th><th>قیمت</th><th>وزن</th></tr></thead><tbody>';
		foreach ($items as $it) {
			$price_html = (int) ($it['total_price'] ?? 0) > 0
				? '<strong>' . esc_html(number_format((int) $it['total_price']) . ' تومان') . '</strong>'
					. (! empty($it['estimated']) ? ' <small>(≈ تقریبی)</small>' : '')
					. '<span class="sub">' . esc_html(number_format((int) $it['unit_price']) . ' تومان (' . ($it['unit_label'] ?? 'واحد') . ')') . '</span>'
				: '<strong>استعلام بگیرید</strong>';

			$html .= '<tr>'
				. '<td><strong>' . esc_html((string) ($it['title'] ?? '')) . '</strong>'
				. '<span class="sub">طول هر ' . esc_html((string) ($it['count_unit'] ?? 'شاخه')) . ' ' . esc_html((string) ($it['length'] ?? '')) . ' متر'
				. (! empty($it['specs']) ? ' · ' . esc_html((string) $it['specs']) : '') . '</span></td>'
				. '<td><strong>' . esc_html((string) ($it['qty'] ?? 0) . ' ' . (string) ($it['count_unit'] ?? 'شاخه')) . '</strong></td>'
				. '<td>' . $price_html . '</td>'
				. '<td><strong dir="ltr">' . esc_html((string) ($it['total_weight'] ?? 0) . ' kg') . '</strong>'
				. '<span class="sub">' . esc_html((string) ($it['total_weight_ton'] ?? 0) . ' تن') . '</span></td>'
				. '</tr>';
		}
		$html .= '</tbody></table>';

		$html .= '<div class="totals">'
			. '<span>جمع وزن: <strong dir="ltr">' . esc_html((string) ($data['total_kg'] ?? 0) . ' kg') . '</strong> (' . esc_html((string) ($data['total_ton'] ?? 0) . ' تن') . ')</span>';
		if ((int) ($data['total_price'] ?? 0) > 0) {
			$html .= '<span>برآورد جمع کل: <strong class="price">' . esc_html(number_format((int) $data['total_price']) . ' تومان') . '</strong>'
				. (! empty($data['has_contact']) ? ' <small>(بدون ردیف‌های استعلامی)</small>' : '') . '</span>';
		}
		$html .= '</div>';

		return $html;
	}

	private static function sanitize_values(array $values): array {
		$clean = [];
		foreach ($values as $k => $v) {
			$key = strtolower((string) preg_replace('/[^a-z0-9_]/i', '', (string) $k));
			if ('' !== $key && is_scalar($v)) {
				$clean[$key] = sanitize_text_field((string) $v);
			}
		}
		return $clean;
	}
}
