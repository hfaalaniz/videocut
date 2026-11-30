namespace VideoCut.App
{
    partial class SplashForm
    {
        /// <summary>Variable del diseñador necesaria.</summary>
        private System.ComponentModel.IContainer components = null;

        /// <summary>Limpia los recursos que se estén usando.</summary>
        protected override void Dispose(bool disposing)
        {
            if (disposing && (components != null))
            {
                components.Dispose();
            }
            base.Dispose(disposing);
        }

        #region Código generado por el Diseñador de Windows Forms

        private void InitializeComponent()
        {
            components = new System.ComponentModel.Container();
            System.ComponentModel.ComponentResourceManager resources = new System.ComponentModel.ComponentResourceManager(typeof(SplashForm));
            pictureIcono = new PictureBox();
            etiquetaNombre = new Label();
            etiquetaLema = new Label();
            etiquetaVersion = new Label();
            barra = new BarraAnimada();
            etiquetaEtapa = new Label();
            etiquetaDerechos = new Label();
            temporizador = new System.Windows.Forms.Timer(components);
            ((System.ComponentModel.ISupportInitialize)pictureIcono).BeginInit();
            SuspendLayout();
            //
            // pictureIcono
            //
            pictureIcono.Image = (Image)resources.GetObject("pictureIcono.Image");
            pictureIcono.Location = new Point(32, 36);
            pictureIcono.Name = "pictureIcono";
            pictureIcono.Size = new Size(96, 96);
            pictureIcono.SizeMode = PictureBoxSizeMode.Zoom;
            pictureIcono.TabIndex = 0;
            pictureIcono.TabStop = false;
            //
            // etiquetaNombre
            //
            etiquetaNombre.Font = new Font("Segoe UI", 22F, FontStyle.Bold);
            etiquetaNombre.Location = new Point(140, 44);
            etiquetaNombre.Name = "etiquetaNombre";
            etiquetaNombre.Size = new Size(300, 41);
            etiquetaNombre.TabIndex = 1;
            etiquetaNombre.Text = "VideoCut";
            //
            // etiquetaLema
            //
            etiquetaLema.Font = new Font("Segoe UI", 10F);
            etiquetaLema.Location = new Point(143, 86);
            etiquetaLema.Name = "etiquetaLema";
            etiquetaLema.Size = new Size(300, 19);
            etiquetaLema.TabIndex = 2;
            etiquetaLema.Text = "Cortador de video sin pérdida";
            //
            // etiquetaVersion
            //
            etiquetaVersion.Font = new Font("Segoe UI", 9F);
            etiquetaVersion.Location = new Point(143, 108);
            etiquetaVersion.Name = "etiquetaVersion";
            etiquetaVersion.Size = new Size(300, 17);
            etiquetaVersion.TabIndex = 3;
            etiquetaVersion.Text = "versión";
            //
            // barra
            //
            barra.Location = new Point(32, 176);
            barra.Name = "barra";
            barra.Size = new Size(416, 6);
            barra.TabIndex = 4;
            //
            // etiquetaEtapa
            //
            etiquetaEtapa.Font = new Font("Segoe UI", 9F);
            etiquetaEtapa.Location = new Point(30, 192);
            etiquetaEtapa.Name = "etiquetaEtapa";
            etiquetaEtapa.Size = new Size(420, 17);
            etiquetaEtapa.TabIndex = 5;
            etiquetaEtapa.Text = "Iniciando…";
            //
            // etiquetaDerechos
            //
            etiquetaDerechos.Font = new Font("Segoe UI", 8F);
            etiquetaDerechos.Location = new Point(30, 230);
            etiquetaDerechos.Name = "etiquetaDerechos";
            etiquetaDerechos.Size = new Size(420, 15);
            etiquetaDerechos.TabIndex = 6;
            etiquetaDerechos.Text = "© 2026 Fabian Alaniz Developers-Soft";
            //
            // temporizador
            //
            temporizador.Interval = 16;
            temporizador.Tick += temporizador_Tick;
            //
            // SplashForm
            //
            AutoScaleDimensions = new SizeF(7F, 15F);
            AutoScaleMode = AutoScaleMode.Font;
            ClientSize = new Size(480, 260);
            Controls.Add(etiquetaDerechos);
            Controls.Add(etiquetaEtapa);
            Controls.Add(barra);
            Controls.Add(etiquetaVersion);
            Controls.Add(etiquetaLema);
            Controls.Add(etiquetaNombre);
            Controls.Add(pictureIcono);
            FormBorderStyle = FormBorderStyle.None;
            Icon = (Icon)resources.GetObject("$this.Icon");
            Name = "SplashForm";
            Opacity = 0D;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.CenterScreen;
            Text = "VideoCut";
            Load += SplashForm_Load;
            ((System.ComponentModel.ISupportInitialize)pictureIcono).EndInit();
            ResumeLayout(false);
        }

        #endregion

        private PictureBox pictureIcono;
        private Label etiquetaNombre;
        private Label etiquetaLema;
        private Label etiquetaVersion;
        private BarraAnimada barra;
        private Label etiquetaEtapa;
        private Label etiquetaDerechos;
        private System.Windows.Forms.Timer temporizador;
    }
}
