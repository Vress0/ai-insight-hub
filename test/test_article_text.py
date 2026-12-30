import unittest

from scripts.article_text import extract


URL = 'https://example.org/story'
TEXT = 'We examined how the model handled long documents.'
ARTICLE = f'<article><p>{TEXT}</p></article>'


class ArticleTextTest(unittest.TestCase):
    def test_preserves_paragraphs_and_inline_text(self):
        html = f'''<head><meta name="description" content="Not the article."></head>
        <nav>Explore the site today.</nav>
        <main><article><header><h1>A story title</h1></header>
        <p>{TEXT}</p><aside>Other articles on this topic.</aside>
        <p>We tested <em>small</em> &amp; <a href="/">large</a> models.<br>Both worked.</p>
        <div class="ad-slot">Try the new service for free.</div>
        <p hidden>Hidden reader-only paragraph.</p><p>{TEXT}</p>
        <pre>function getArticles() {{}}</pre>
        <p data-nosnippet>Do not show this paragraph.</p>
        <p style="display: none">Hidden alternate paragraph.</p>
        <div class="related-posts">More interesting headlines.</div>
        </article></main><footer>Terms and conditions apply.</footer>'''
        self.assertEqual(extract(html, URL), [TEXT, 'We tested small & large models. Both worked.'])

    def test_github_readme_and_arxiv_abstract(self):
        github = 'https://github.com/example/project'
        content = f'<main><p>Browse contributors and releases here.</p><article class="markdown-body"><p>{TEXT}</p></article></main>'
        self.assertEqual(extract(content, github), [TEXT])
        self.assertEqual(extract('<main><p>This repository is empty.</p></main>', github), [])
        arxiv = f'<blockquote class="abstract mathjax"><span>Abstract:</span> {TEXT}</blockquote><p>Subjects and references go here.</p>'
        self.assertEqual(extract(arxiv, 'https://arxiv.org/abs/1234.56789'), [TEXT])

    def test_news_blog_landing(self):
        for wrapper in ('section itemprop="articleBody"', 'main', 'div class="entry-content"', 'body'):
            with self.subTest(wrapper=wrapper):
                self.assertEqual(extract(f'<{wrapper}><p>{TEXT}</p></{wrapper.split()[0]}>', URL), [TEXT])

    def test_blocked_or_unreadable(self):
        for html in (
            '', '<meta name="description" content="This is only a summary.">',
            '<script>Build the article dynamically.</script>',
            '<div class="advertisement">Try the product for free.</div>',
            '<a href="/">This is only a link to an article.</a>',
            '<title>404 Not Found</title>' + ARTICLE,
            '<h1>Access denied</h1>' + ARTICLE,
            '<title>Just a moment...</title>' + ARTICLE,
            '<meta name="robots" content="follow, nosnippet">' + ARTICLE,
            '<meta name="googlebot" content="max-snippet: 0">' + ARTICLE,
            '<script type="application/ld+json">{"isAccessibleForFree":false}</script>' + ARTICLE,
            ARTICLE + '<p>Subscribe to continue reading.</p>',
            ARTICLE + '<div id="paywall-overlay"></div>',
            ARTICLE + '<p>Verify you are human.</p>',
            ARTICLE + '<form id="challenge-form"></form>',
        ):
            with self.subTest(html=html):
                self.assertEqual(extract(html, URL), [])

    def test_layout_class_names_do_not_suppress_the_page(self):
        html = f'''<html class="feature-menu"><body class="has-sidebar">
        <div class="flex-wrap-footer"><main><article class="newsletter-post author_42">
        <p>{TEXT}</p><div class="newsletter-form">Subscribe for the latest news.</div>
        </article></main></div></body></html>'''
        self.assertEqual(extract(html, URL), [TEXT])
