# Shopping experience

App Config → App Studio → Choose a tool. Design management and Shopping experience share the Studio draft, revision and publication workflow. AppHost migration studio_design_and_shopping includes qa/studio-design.sql followed by qa/studio-shopping.sql. Do not reapply.

Read shopping from read_studio_config. Keep the complete configuration when saving with studio_workspace. Historical snapshots opened in the editor use bundled defaults for missing settings.

- Product details configures gallery shape, slider, description, rating and purchase buttons.
- Cart customization replaces {amount} with formatted savings. The whole-rupee progress target is presentation only. Match it to the actual eligibility policy at integration.
- Search management shares home.search and home.placeholder with Header. Trending terms are comma separated. Suggestions and recent searches in the preview use sample data. No customer history is collected here.
- Product badges supplies style, colors and enabled flags for four badges. Limited stock uses a positive unit threshold. This is separate from inventory alerts.
- Out of stock supports Keep, Last or Hide. Hide takes precedence over grey images and Notify Me. No customer subscriptions are created by the preview.

Customer release, purchase actions, actual pricing, search, recommendations, badge assignment and restock messages need the separate customer integration.
