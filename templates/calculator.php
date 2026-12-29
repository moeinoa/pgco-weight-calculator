<?php
/**
 * Public template for the PGCO weight calculator.
 * Desktop matches Figma frame 180:3770; mobile (<900px) uses collapsible accordion panels + sticky add bar.
 *
 * @var array<int,array<string,mixed>> $pgco_wc_products
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

$pgco_wc_first = $pgco_wc_products[0] ?? null;
?>
<section class="pgco-wc" dir="rtl" data-pgco-wc-app>
	<header class="pgco-wc__header">
		<p class="pgco-wc__lead">مقطع و ابعاد را وارد کنید تا وزن هر شاخه و وزن کل را ببینید. چند مقطع را پشت‌سرهم اضافه کنید و لیست را برای دریافت قیمت بفرستید.</p>
	</header>

	<!-- Step 1: Section picker -->
	<div class="pgco-wc__panel" data-pgco-wc-panel="step1">
		<div class="pgco-wc__panel-head">
			<div>
				<span class="pgco-wc__step">مرحله ۱</span>
				<h3 class="pgco-wc__title">مقطع را انتخاب کنید</h3>
			</div>
			<button type="button" class="pgco-wc__collapse-btn" data-pgco-wc-toggle="step1" aria-expanded="true" aria-label="باز/بسته کردن">
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
			</button>
		</div>
		<div class="pgco-wc__panel-body">
			<!-- Mobile custom section dropdown (Ahanshahr pattern, shown < 768px) -->
			<?php if ($pgco_wc_first) : ?>
				<div class="pgco-wc__mobile-picker" data-pgco-wc-picker>
					<button
						type="button"
						class="pgco-wc__picker-btn"
						data-pgco-wc-picker-btn
						aria-haspopup="listbox"
						aria-expanded="false"
					>
						<span class="pgco-wc__picker-icon" data-pgco-wc-picker-icon aria-hidden="true"><?php echo $pgco_wc_first['icon_svg']; // phpcs:ignore WordPress.Security.EscapeOutput -- static SVG from PGCO_WC_Shapes ?></span>
						<span class="pgco-wc__picker-text">
							<strong data-pgco-wc-picker-title><?php echo esc_html($pgco_wc_first['title']); ?></strong>
							<small data-pgco-wc-picker-sub><?php echo esc_html((string) ($pgco_wc_first['subtitle'] ?? '')); ?></small>
						</span>
						<svg class="pgco-wc__picker-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</button>
					<ul class="pgco-wc__picker-list" role="listbox" data-pgco-wc-picker-list hidden>
						<?php foreach ($pgco_wc_products as $idx => $prod) : ?>
							<li>
								<button
									type="button"
									class="pgco-wc__picker-opt<?php echo 0 === $idx ? ' is-active' : ''; ?>"
									role="option"
									aria-selected="<?php echo 0 === $idx ? 'true' : 'false'; ?>"
									data-pgco-wc-product="<?php echo esc_attr($prod['id']); ?>"
								>
									<span class="pgco-wc__picker-opt-icon" aria-hidden="true"><?php echo $prod['icon_svg']; // phpcs:ignore WordPress.Security.EscapeOutput -- static SVG from PGCO_WC_Shapes ?></span>
									<span class="pgco-wc__picker-opt-text">
										<strong><?php echo esc_html($prod['title']); ?></strong>
										<?php if (! empty($prod['subtitle'])) : ?>
											<small><?php echo esc_html($prod['subtitle']); ?></small>
										<?php endif; ?>
									</span>
									<svg class="pgco-wc__picker-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
								</button>
							</li>
						<?php endforeach; ?>
					</ul>
				</div>
			<?php endif; ?>
			<div class="pgco-wc__cards" role="tablist" aria-label="انتخاب مقطع">
				<?php foreach ($pgco_wc_products as $idx => $prod) : ?>
					<button
						type="button"
						class="pgco-wc__card<?php echo 0 === $idx ? ' is-active' : ''; ?>"
						role="tab"
						aria-selected="<?php echo 0 === $idx ? 'true' : 'false'; ?>"
						data-pgco-wc-product="<?php echo esc_attr($prod['id']); ?>"
					>
						<span class="pgco-wc__card-icon"><?php echo $prod['icon_svg']; // phpcs:ignore WordPress.Security.EscapeOutput -- static SVG from PGCO_WC_Shapes ?></span>
						<span class="pgco-wc__card-title"><?php echo esc_html($prod['title']); ?></span>
						<?php if (! empty($prod['subtitle'])) : ?>
							<span class="pgco-wc__card-sub"><?php echo esc_html($prod['subtitle']); ?></span>
						<?php endif; ?>
					</button>
				<?php endforeach; ?>
			</div>
		</div>
	</div>

	<!-- Step 2 workspace: 3 columns on desktop (fields | schematic | results) -->
	<div class="pgco-wc__workspace">
		<!-- Column 1: Specs & dimensions -->
		<div class="pgco-wc__panel" data-pgco-wc-panel="specs">
			<div class="pgco-wc__panel-head">
				<div>
					<span class="pgco-wc__step">مرحله ۲</span>
					<h3 class="pgco-wc__title">مشخصات و ابعاد</h3>
				</div>
				<button type="button" class="pgco-wc__collapse-btn" data-pgco-wc-toggle="specs" aria-expanded="true" aria-label="باز/بسته کردن">
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
				</button>
			</div>
			<div class="pgco-wc__panel-body">
				<form class="pgco-wc__form" data-pgco-wc-form onsubmit="return false">
					<div class="pgco-wc__field" data-pgco-wc-subcat-wrap hidden>
						<label class="pgco-wc__label" for="pgco-wc-subcat-select">نوع محصول</label>
						<select id="pgco-wc-subcat-select" class="pgco-wc__input" data-pgco-wc-subcat-select></select>
					</div>
					<div class="pgco-wc__fields" data-pgco-wc-fields></div>

					<div class="pgco-wc__field" data-pgco-wc-length-wrap>
						<label class="pgco-wc__label" for="pgco-wc-length-input">طول شاخه (متر)</label>
						<div class="pgco-wc__len-pills" data-pgco-wc-len-pills></div>
						<input id="pgco-wc-length-input" class="pgco-wc__input" type="number" inputmode="decimal" step="0.1" min="0.1" value="6" data-pgco-wc-length>
					</div>

					<div class="pgco-wc__field">
						<label class="pgco-wc__label" for="pgco-wc-qty-input">تعداد <span data-pgco-wc-count-unit>شاخه</span></label>
						<div class="pgco-wc__stepper">
							<button type="button" class="pgco-wc__step-btn pgco-wc__step-btn--plus" data-pgco-wc-qty-step="1" aria-label="افزایش تعداد">+</button>
							<input id="pgco-wc-qty-input" class="pgco-wc__step-input" type="number" inputmode="numeric" step="1" min="1" value="10" data-pgco-wc-qty>
							<button type="button" class="pgco-wc__step-btn pgco-wc__step-btn--minus" data-pgco-wc-qty-step="-1" aria-label="کاهش تعداد">−</button>
						</div>
					</div>
				</form>
			</div>
		</div>

		<!-- Column 2: Technical schematic -->
		<div class="pgco-wc__panel" data-pgco-wc-panel="schematic">
			<div class="pgco-wc__panel-head">
				<h3 class="pgco-wc__title">نقشه فنی و شماتیک</h3>
				<button type="button" class="pgco-wc__collapse-btn" data-pgco-wc-toggle="schematic" aria-expanded="true" aria-label="باز/بسته کردن">
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
				</button>
			</div>
			<div class="pgco-wc__panel-body">
				<div class="pgco-wc__schematic" data-pgco-wc-schematic></div>
				<p class="pgco-wc__caption">با انتخاب هر ورودی، اندازه‌گذاری مربوط به آن روی شماتیک پررنگ می‌شود.</p>
				<hr class="pgco-wc__divider">
				<p class="pgco-wc__caption">وزن تئوریک · ابعاد اسمی · وزن واقعی بار در محدوده تلرانس استاندارد ممکن است کمی متفاوت باشد.</p>
			</div>
		</div>

		<!-- Column 3: Calculated weight + live price -->
		<div class="pgco-wc__panel pgco-wc__panel--result" data-pgco-wc-panel="result">
			<div class="pgco-wc__panel-head">
				<h3 class="pgco-wc__title">وزن محاسبه‌شده</h3>
			</div>
			<div class="pgco-wc__panel-body pgco-wc__result-body">
				<div class="pgco-wc__stat-box">
					<span class="pgco-wc__stat-label">وزن هر <span data-pgco-wc-unit-label>شاخه</span> (کیلوگرم)</span>
					<output class="pgco-wc__stat-value" data-pgco-wc-unit-weight aria-live="polite">۰</output>
				</div>

				<div class="pgco-wc__stat-box pgco-wc__stat-box--accent">
					<span class="pgco-wc__stat-label">وزن کل برای <span data-pgco-wc-qty-label>۱۰</span> <span data-pgco-wc-unit-label-total>شاخه</span> (کیلوگرم)</span>
					<output class="pgco-wc__stat-value pgco-wc__stat-value--accent" data-pgco-wc-total-weight aria-live="polite">۰</output>
				</div>

				<div class="pgco-wc__price-preview" data-pgco-wc-price-preview aria-live="polite">
					<span class="pgco-wc__price-muted">در حال محاسبه‌ی قیمت...</span>
				</div>

				<dl class="pgco-wc__specs">
					<div class="pgco-wc__spec-row">
						<dt>وزن هر متر</dt>
						<dd dir="ltr"><span data-pgco-wc-kgm>۰</span> kg</dd>
					</div>
					<div class="pgco-wc__spec-row">
						<dt>مساحت مقطع</dt>
						<dd dir="ltr"><span data-pgco-wc-area>۰</span> mm²</dd>
					</div>
					<div class="pgco-wc__spec-row">
						<dt>طول کل</dt>
						<dd dir="ltr"><span data-pgco-wc-total-len>۰</span> m</dd>
					</div>
				</dl>

				<button type="button" class="pgco-wc__btn-primary" data-pgco-wc-add data-pgco-wc-main-add>افزودن به لیست محاسبه‌ها</button>
			</div>
		</div>
	</div>

	<!-- Phase 3 list container -->
	<div class="pgco-wc__list-mount" data-pgco-wc-list-section></div>

	<!-- Mobile sticky bottom add bar (Ahanshahr pattern) -->
	<div class="pgco-wc__sticky-bar" data-pgco-wc-sticky>
		<div class="pgco-wc__sticky-meta">
			<span class="pgco-wc__sticky-label">وزن کل</span>
			<strong class="pgco-wc__sticky-val"><span data-pgco-wc-sticky-weight>۰</span> کیلوگرم</strong>
		</div>
		<button type="button" class="pgco-wc__btn-primary pgco-wc__sticky-btn" data-pgco-wc-add>افزودن به لیست</button>
	</div>
</section>
